CREATE INDEX IF NOT EXISTS results_by_course ON results(course);
CREATE INDEX IF NOT EXISTS requests_by_manual ON publication_requests(manual);
CREATE INDEX IF NOT EXISTS requests_by_requester ON publication_requests(requester);
CREATE INDEX IF NOT EXISTS resets_by_username ON password_resets(username);

-- optional: users_unique_email
CREATE UNIQUE INDEX IF NOT EXISTS users_unique_email
    ON users(lower(trim(email))) WHERE trim(email) <> '';
