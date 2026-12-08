const argon2 = require('argon2');

(async () => {
  try {
    const hash = await argon2.hash('demo@password123');
    console.log(hash);
  } catch (err) {
    console.error('Error:', err.message);
  }
})();
