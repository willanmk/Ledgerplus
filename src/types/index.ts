// TypeScript type definitions – Phase 0 scaffold

// Money is always stored as integers (minor units)
export type MoneyMinorUnits = number; // e.g. 50000 = KSh 500.00 in KES (cents)

// Core domain types
export interface User {
  id: number;
  email: string;
  password_hash: string;
  timezone: string;
  enable_2fa: boolean;
  ai_enabled: boolean;
  ai_data_level: 1 | 2 | 3; // 1=aggregates, 2=include names, 3=full
  created_at: Date;
}

export interface Organization {
  id: number;
  user_id?: number; // null for personal
  name: string;
  currency_code: string; // KES, USD, EUR, ZAR, etc.
  date_format: string;
  timezone: string;
  business_name?: string;
  tax_rate: number; // e.g. 15 for VAT
  created_at: Date;
}

export interface Account {
  id: number;
  org_id: number;
  name: string;
  type: 'bank' | 'cash' | 'credit_card' | 'loan' | 'mortgage' | 'investment' | 'property' | 'vehicle' | 'business_account' | 'other_asset' | 'other_liability';
  currency_code: string;
  balance_minor_units: MoneyMinorUnits;
  opening_date: Date;
  is_business: boolean;
  order: number;
  created_at: Date;
}

export interface Category {
  id: number;
  org_id: number;
  name: string;
  type: 'fixed' | 'variable' | 'discretionary';
  parent_id?: number;
  is_business: boolean;
  created_at: Date;
}

export interface Transaction {
  id: number;
  org_id: number;
  date: Date;
  type: 'income' | 'expense' | 'transfer';
  amount_minor_units: MoneyMinorUnits;
  currency_code: string;
  description: string;
  notes?: string;
  category_id?: number;
  payee_name?: string;
  is_split: boolean;
  parent_tx_id?: number;
  is_recurring: boolean;
  recurring_rule?: Record<string, unknown>; // JSON
  is_business: boolean;
  rule_id?: number;
  created_at: Date;
}

export interface TransactionLine {
  id: number;
  tx_id: number;
  account_id: number;
  amount_minor_units: MoneyMinorUnits;
  balance_after: MoneyMinorUnits;
  created_at: Date;
}

// API Response envelope
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
  timestamp: string;
}
