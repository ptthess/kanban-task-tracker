-- Kanban Task Tracker — Supabase schema
--
-- Run this in the SQL editor of the Hess Programming Supabase project.
-- Before running, replace YOUR_ALLOWED_EMAIL@example.com with the Google account
-- that may read and write boards. Do not commit a filled-in copy of this file.

CREATE OR REPLACE FUNCTION get_authenticated_user_email()
RETURNS TEXT AS $$
DECLARE
    user_email TEXT;
BEGIN
    SELECT email INTO user_email
    FROM auth.users
    WHERE id = auth.uid();

    RETURN LOWER(user_email);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE boards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read boards for authorized user" ON boards;
DROP POLICY IF EXISTS "Allow insert boards for authorized user" ON boards;
DROP POLICY IF EXISTS "Allow update boards for authorized user" ON boards;
DROP POLICY IF EXISTS "Allow delete boards for authorized user" ON boards;

CREATE POLICY "Allow read boards for authorized user"
ON boards FOR SELECT
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow insert boards for authorized user"
ON boards FOR INSERT
TO authenticated
WITH CHECK (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow update boards for authorized user"
ON boards FOR UPDATE
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
)
WITH CHECK (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow delete boards for authorized user"
ON boards FOR DELETE
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

DROP TRIGGER IF EXISTS update_boards_updated_at ON boards;

CREATE TRIGGER update_boards_updated_at
    BEFORE UPDATE ON boards
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

INSERT INTO boards (id, name)
VALUES ('default-board', 'My Board')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL DEFAULT 'default-board' REFERENCES boards(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'Task',
    due_date TIMESTAMPTZ,
    column_name TEXT NOT NULL DEFAULT 'ideas',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_column ON tickets(column_name);
CREATE INDEX IF NOT EXISTS idx_tickets_board_id ON tickets(board_id);
CREATE INDEX IF NOT EXISTS idx_tickets_board_column ON tickets(board_id, column_name);

ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read for authorized user" ON tickets;
DROP POLICY IF EXISTS "Allow insert for authorized user" ON tickets;
DROP POLICY IF EXISTS "Allow update for authorized user" ON tickets;
DROP POLICY IF EXISTS "Allow delete for authorized user" ON tickets;

CREATE POLICY "Allow read for authorized user"
ON tickets FOR SELECT
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow insert for authorized user"
ON tickets FOR INSERT
TO authenticated
WITH CHECK (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow update for authorized user"
ON tickets FOR UPDATE
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
)
WITH CHECK (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

CREATE POLICY "Allow delete for authorized user"
ON tickets FOR DELETE
TO authenticated
USING (
    get_authenticated_user_email() = LOWER('YOUR_ALLOWED_EMAIL@example.com')
);

DROP TRIGGER IF EXISTS update_tickets_updated_at ON tickets;

CREATE TRIGGER update_tickets_updated_at
    BEFORE UPDATE ON tickets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();
