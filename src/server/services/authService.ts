import { Pool } from 'pg';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';

export interface AuthToken {
  userId: number;
  workspaceId: number;
  workspaceType: 'personal' | 'business';
  availableWorkspaces: number[];
  sessionId: string;
}

export class AuthService {
  constructor(private pool: Pool) {}

  async hashPassword(password: string): Promise<string> {
    return argon2.hash(password);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return argon2.verify(hash, password);
  }

  async register(
    email: string,
    password: string,
    timezone: string = 'Africa/Johannesburg'
  ): Promise<{ userId: number; orgId: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Check if email exists
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [
        email.toLowerCase(),
      ]);
      if (existing.rows.length > 0) {
        throw new Error('Email already registered');
      }

      // Hash password
      const passwordHash = await this.hashPassword(password);

      // Create user
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, timezone) 
         VALUES ($1, $2, $3) RETURNING id`,
        [email.toLowerCase(), passwordHash, timezone]
      );
      const userId = userResult.rows[0].id;

      // Create default organization with workspace_type
      const orgResult = await client.query(
        `INSERT INTO organizations (user_id, name, timezone, workspace_type, color, date_format) 
         VALUES ($1, $2, $3, 'personal', '#10b981', 'YYYY-MM-DD') RETURNING id`,
        [userId, 'Personal', timezone]
      );
      const orgId = orgResult.rows[0].id;

      // Create default categories
      const defaultCategories = [
        { name: 'Salary', type: 'income' },
        { name: 'Groceries', type: 'variable' },
        { name: 'Utilities', type: 'fixed' },
        { name: 'Rent', type: 'fixed' },
        { name: 'Entertainment', type: 'discretionary' },
        { name: 'Transport', type: 'variable' },
        { name: 'Other Income', type: 'income' },
        { name: 'Other Expense', type: 'variable' },
      ];

      for (const cat of defaultCategories) {
        await client.query(
          `INSERT INTO categories (org_id, name, type) VALUES ($1, $2, $3)`,
          [orgId, cat.name, cat.type === 'income' ? 'variable' : cat.type]
        );
      }

      await client.query('COMMIT');
      return { userId, orgId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async login(email: string, password: string): Promise<AuthToken> {
    const result = await this.pool.query(
      `SELECT id, password_hash FROM users WHERE email = $1`,
      [email.toLowerCase()]
    );

    if (result.rows.length === 0) {
      throw new Error('Invalid email or password');
    }

    const user = result.rows[0];
    const isValid = await this.verifyPassword(password, user.password_hash);

    if (!isValid) {
      throw new Error('Invalid email or password');
    }

    // Get user's workspaces
    const workspaceResult = await this.pool.query(
      `SELECT id, workspace_type FROM organizations WHERE user_id = $1 ORDER BY workspace_type DESC, created_at ASC`,
      [user.id]
    );

    if (workspaceResult.rows.length === 0) {
      throw new Error('No workspace found');
    }

    const workspaceIds = workspaceResult.rows.map(row => row.id);
    const activeWorkspaceId = workspaceIds[0]; // Personal workspace first
    const activeWorkspaceType = workspaceResult.rows[0].workspace_type;

    const sessionId = randomUUID();

    return {
      userId: user.id,
      workspaceId: activeWorkspaceId,
      workspaceType: activeWorkspaceType,
      availableWorkspaces: workspaceIds,
      sessionId,
    };
  }

  async enableTOTP(userId: number): Promise<{ secret: string; qrCode: string }> {
    const speakeasy = await import('speakeasy');
    const qrcode = await import('qrcode');

    const secret = speakeasy.generateSecret({
      name: 'LedgerLens',
      issuer: 'LedgerLens',
      length: 32,
    });

    const qr = await qrcode.toDataURL(secret.otpauth_url!);

    // Store secret (temporary, needs verification)
    await this.pool.query(
      `UPDATE users SET totp_secret = $1 WHERE id = $2`,
      [secret.base32, userId]
    );

    return {
      secret: secret.base32,
      qrCode: qr,
    };
  }

  async verifyTOTP(userId: number, token: string): Promise<boolean> {
    const result = await this.pool.query(`SELECT totp_secret FROM users WHERE id = $1`, [
      userId,
    ]);

    if (result.rows.length === 0) {
      return false;
    }

    const speakeasy = await import('speakeasy');
    const secret = result.rows[0].totp_secret;

    const verified = speakeasy.totp.verify({
      secret,
      encoding: 'base32',
      token,
      window: 2,
    });

    if (verified) {
      await this.pool.query(`UPDATE users SET enable_2fa = true WHERE id = $1`, [userId]);
    }

    return !!verified;
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<void> {
    // Get user's current password hash
    const result = await this.pool.query(`SELECT password_hash FROM users WHERE id = $1`, [userId]);

    if (result.rows.length === 0) {
      throw new Error('User not found');
    }

    // Verify current password
    const isValid = await this.verifyPassword(currentPassword, result.rows[0].password_hash);
    if (!isValid) {
      throw new Error('Current password is incorrect');
    }

    // Hash new password and update
    const newHash = await this.hashPassword(newPassword);
    await this.pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, userId]);
  }
}
