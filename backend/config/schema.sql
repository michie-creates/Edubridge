-- ============================================================
-- EduBridge Africa — PostgreSQL Database Schema
-- ============================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm"; -- For fuzzy search on university names

-- ─── USERS ────────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email         VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) DEFAULT 'student' CHECK (role IN ('student', 'admin', 'counselor')),
  is_verified   BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  last_login    TIMESTAMPTZ,
  refresh_token TEXT
);

-- ─── STUDENT PROFILES ─────────────────────────────────────────────────────────
CREATE TABLE student_profiles (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id             UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  first_name          VARCHAR(100) NOT NULL,
  last_name           VARCHAR(100) NOT NULL,
  date_of_birth       DATE,
  country_of_origin   VARCHAR(100) NOT NULL,
  nationality         VARCHAR(100),
  phone               VARCHAR(30),
  profile_image_url   TEXT,

  -- Academic Background
  current_gpa         DECIMAL(3,2),
  gpa_scale           DECIMAL(3,1) DEFAULT 4.0,
  degree_level        VARCHAR(50) CHECK (degree_level IN ('undergraduate','masters','phd','diploma')),
  field_of_study      VARCHAR(150),
  current_institution VARCHAR(200),
  graduation_year     INTEGER,

  -- Standardized Test Scores
  sat_score           INTEGER,
  act_score           INTEGER,
  gre_verbal          INTEGER,
  gre_quantitative    INTEGER,
  gmat_score          INTEGER,
  ielts_score         DECIMAL(3,1),
  toefl_score         INTEGER,
  duolingo_score      INTEGER,

  -- Extras
  work_experience_years INTEGER DEFAULT 0,
  volunteer_hours       INTEGER DEFAULT 0,
  publications          INTEGER DEFAULT 0,
  awards                TEXT,
  extracurriculars      TEXT[],
  languages             TEXT[],
  personal_statement    TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ─── UNIVERSITIES ─────────────────────────────────────────────────────────────
CREATE TABLE universities (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name                  VARCHAR(300) NOT NULL,
  country               VARCHAR(100) NOT NULL,
  city                  VARCHAR(100),
  website               TEXT,
  logo_url              TEXT,
  world_ranking         INTEGER,
  qs_ranking            INTEGER,
  times_ranking         INTEGER,
  acceptance_rate       DECIMAL(5,2),

  -- Requirements
  min_gpa               DECIMAL(3,2),
  required_degree_level TEXT[],
  min_ielts             DECIMAL(3,1),
  min_toefl             INTEGER,
  min_sat               INTEGER,
  min_gre_verbal        INTEGER,
  min_gre_quant         INTEGER,

  -- Programs
  programs              TEXT[],
  tuition_usd_per_year  INTEGER,
  scholarships_available BOOLEAN DEFAULT FALSE,
  scholarship_details   TEXT,

  -- African student stats
  african_students_enrolled INTEGER,
  african_student_percentage DECIMAL(5,2),
  africa_friendly_score DECIMAL(3,1), -- 1–10 score we assign

  description           TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

-- ─── APPLICATIONS ─────────────────────────────────────────────────────────────
CREATE TABLE applications (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id      UUID REFERENCES student_profiles(id) ON DELETE CASCADE,
  university_id   UUID REFERENCES universities(id) ON DELETE CASCADE,
  program         VARCHAR(200),
  status          VARCHAR(50) DEFAULT 'draft'
                  CHECK (status IN ('draft','submitted','under_review','accepted','rejected','waitlisted','deferred')),
  ai_success_rate DECIMAL(5,2), -- AI-calculated success %
  deadline        DATE,
  submitted_at    TIMESTAMPTZ,
  decision_date   DATE,
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_id, university_id, program)
);

-- ─── AI ANALYSIS LOGS ─────────────────────────────────────────────────────────
CREATE TABLE ai_analyses (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id    UUID REFERENCES student_profiles(id) ON DELETE CASCADE,
  university_id UUID REFERENCES universities(id),
  analysis_type VARCHAR(50) CHECK (analysis_type IN ('admission_score','profile_review','essay_feedback','match_recommendations')),
  input_data    JSONB,
  ai_response   JSONB,
  tokens_used   INTEGER,
  model_used    VARCHAR(50),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ─── COUNSELOR MESSAGES ───────────────────────────────────────────────────────
CREATE TABLE messages (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  sender_id   UUID REFERENCES users(id),
  receiver_id UUID REFERENCES users(id),
  content     TEXT NOT NULL,
  is_read     BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ─── AUDIT LOGS (Security) ────────────────────────────────────────────────────
CREATE TABLE audit_logs (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID REFERENCES users(id),
  action      VARCHAR(100) NOT NULL,
  entity_type VARCHAR(50),
  entity_id   UUID,
  ip_address  INET,
  user_agent  TEXT,
  details     JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ─── INDEXES ──────────────────────────────────────────────────────────────────
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_student_country ON student_profiles(country_of_origin);
CREATE INDEX idx_student_field ON student_profiles(field_of_study);
CREATE INDEX idx_universities_country ON universities(country);
CREATE INDEX idx_universities_ranking ON universities(world_ranking);
CREATE INDEX idx_applications_student ON applications(student_id);
CREATE INDEX idx_applications_status ON applications(status);
CREATE INDEX idx_ai_logs_student ON ai_analyses(student_id);
CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
CREATE INDEX idx_uni_name_trgm ON universities USING GIN (name gin_trgm_ops);

-- ─── TRIGGERS (auto-update updated_at) ───────────────────────────────────────
CREATE OR REPLACE FUNCTION update_timestamp()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON student_profiles
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();
CREATE TRIGGER trg_universities_updated BEFORE UPDATE ON universities
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();
CREATE TRIGGER trg_applications_updated BEFORE UPDATE ON applications
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();
