CREATE UNIQUE INDEX IF NOT EXISTS users_unique_email
    ON users(lower(trim(email))) WHERE trim(email) <> '';
