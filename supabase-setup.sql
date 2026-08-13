-- Create timeline_entries table
CREATE TABLE IF NOT EXISTS timeline_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  photo TEXT, -- legacy single-photo column, superseded by photos (kept for rollout compat)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create letters table
CREATE TABLE IF NOT EXISTS letters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  is_opened BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create flowers table
CREATE TABLE IF NOT EXISTS flowers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message TEXT NOT NULL,
  is_bloomed BOOLEAN DEFAULT FALSE,
  type TEXT NOT NULL CHECK (type IN ('rose', 'tulip', 'daisy', 'lily', 'sunflower')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create app_settings table (for password)
CREATE TABLE IF NOT EXISTS app_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE timeline_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE flowers ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

-- Create policies to allow public access (since we're using password in app)
CREATE POLICY "Allow all operations on timeline_entries" ON timeline_entries FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on letters" ON letters FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on flowers" ON flowers FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on app_settings" ON app_settings FOR ALL USING (true) WITH CHECK (true);

-- Create app_logs table (for error/info logging)
CREATE TABLE IF NOT EXISTS app_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  level TEXT NOT NULL CHECK (level IN ('info', 'error')),
  action TEXT NOT NULL,
  message TEXT,
  details JSONB,
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE app_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all operations on app_logs" ON app_logs FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_app_logs_created_at ON app_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_app_logs_level ON app_logs(level);

-- Storage bucket for photos (moved from base64 in DB to object storage)
INSERT INTO storage.buckets (id, name, public)
VALUES ('photos', 'photos', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public photo read" ON storage.objects
  FOR SELECT USING (bucket_id = 'photos');
CREATE POLICY "Public photo insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'photos');
CREATE POLICY "Public photo update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'photos') WITH CHECK (bucket_id = 'photos');
CREATE POLICY "Public photo delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'photos');

-- Auto-update trigger for updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_updated_at_timeline
  BEFORE UPDATE ON timeline_entries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER set_updated_at_letters
  BEFORE UPDATE ON letters
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER set_updated_at_flowers
  BEFORE UPDATE ON flowers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_timeline_entries_date ON timeline_entries(date);
CREATE INDEX IF NOT EXISTS idx_letters_created_at ON letters(created_at);
CREATE INDEX IF NOT EXISTS idx_flowers_created_at ON flowers(created_at);
CREATE INDEX IF NOT EXISTS idx_timeline_entries_updated_at ON timeline_entries(updated_at);
CREATE INDEX IF NOT EXISTS idx_letters_updated_at ON letters(updated_at);
CREATE INDEX IF NOT EXISTS idx_flowers_updated_at ON flowers(updated_at);
