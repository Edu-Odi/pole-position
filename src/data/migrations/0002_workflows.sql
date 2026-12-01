-- 0002: Course Planner (Workflows, Abschnitte, Knoten, Verbindungen)
-- Linear und Visual Flow lesen und schreiben dieselben Tabellen:
--   workflow_nodes.seq      = Reihenfolge im Hauptpfad (NULL = nicht im Hauptpfad / Nebenzweig)
--   workflow_nodes.pos_x/y  = Position im Visual Flow
--   workflow_connections    = bewertete Übergänge (nie stillschweigend gelöscht)

CREATE TABLE workflows (
  id                      TEXT PRIMARY KEY,
  name                    TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description             TEXT NOT NULL DEFAULT '',
  course_level            TEXT NOT NULL DEFAULT 'mixed'
                          CHECK (course_level IN ('beginner', 'beginner_intermediate', 'intermediate',
                                                  'intermediate_advanced', 'advanced', 'mixed')),
  estimated_duration_min  INTEGER CHECK (estimated_duration_min IS NULL OR estimated_duration_min >= 0),
  goal                    TEXT NOT NULL DEFAULT '',
  notes                   TEXT NOT NULL DEFAULT '',
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
) STRICT;
CREATE INDEX idx_workflows_updated ON workflows (updated_at);
CREATE INDEX idx_workflows_name ON workflows (name COLLATE NOCASE);

CREATE TABLE workflow_sections (
  id                   TEXT PRIMARY KEY,
  workflow_id          TEXT NOT NULL REFERENCES workflows (id) ON DELETE CASCADE,
  name                 TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description          TEXT NOT NULL DEFAULT '',
  notes                TEXT NOT NULL DEFAULT '',
  planned_duration_min INTEGER CHECK (planned_duration_min IS NULL OR planned_duration_min >= 0),
  position             INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
) STRICT;
CREATE INDEX idx_workflow_sections_workflow ON workflow_sections (workflow_id, position);

-- Eine Zeile je Karte im Kurs. Dieselbe Figur kann mehrfach vorkommen; "note" sind freie Karten (z. B. "Stretching").
CREATE TABLE workflow_nodes (
  id          TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'figure' CHECK (kind IN ('figure', 'note')),
  figure_id   TEXT REFERENCES figures (id) ON DELETE RESTRICT,
  label       TEXT NOT NULL DEFAULT '',
  section_id  TEXT REFERENCES workflow_sections (id) ON DELETE SET NULL,
  seq         INTEGER,
  duration_min INTEGER CHECK (duration_min IS NULL OR duration_min >= 0),
  notes       TEXT NOT NULL DEFAULT '',
  pos_x       REAL,
  pos_y       REAL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  CHECK ((kind = 'figure' AND figure_id IS NOT NULL) OR (kind = 'note' AND figure_id IS NULL AND length(trim(label)) > 0))
) STRICT;
CREATE INDEX idx_workflow_nodes_workflow ON workflow_nodes (workflow_id, seq);
CREATE INDEX idx_workflow_nodes_figure ON workflow_nodes (figure_id);

CREATE TABLE workflow_connections (
  id               TEXT PRIMARY KEY,
  workflow_id      TEXT NOT NULL REFERENCES workflows (id) ON DELETE CASCADE,
  source_node_id   TEXT NOT NULL REFERENCES workflow_nodes (id) ON DELETE CASCADE,
  target_node_id   TEXT NOT NULL REFERENCES workflow_nodes (id) ON DELETE CASCADE,
  rating           TEXT NOT NULL DEFAULT 'unreviewed'
                   CHECK (rating IN ('recommended', 'possible', 'not_recommended', 'unreviewed')),
  description      TEXT NOT NULL DEFAULT '',
  prerequisites    TEXT NOT NULL DEFAULT '',
  technical_notes  TEXT NOT NULL DEFAULT '',
  alternative_notes TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  CHECK (source_node_id <> target_node_id),
  UNIQUE (source_node_id, target_node_id)
) STRICT;
CREATE INDEX idx_workflow_connections_workflow ON workflow_connections (workflow_id);
CREATE INDEX idx_workflow_connections_target ON workflow_connections (target_node_id);

-- Vorschläge, die die Trainerin für einen Knoten ausgeblendet hat
CREATE TABLE dismissed_suggestions (
  workflow_id     TEXT NOT NULL REFERENCES workflows (id) ON DELETE CASCADE,
  context_node_id TEXT NOT NULL REFERENCES workflow_nodes (id) ON DELETE CASCADE,
  figure_id       TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (workflow_id, context_node_id, figure_id)
) STRICT;
