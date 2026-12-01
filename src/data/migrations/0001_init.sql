-- 0001: Figurenbibliothek (Modul 1)
-- Zeitstempel: ISO-8601 UTC als TEXT. Fremdschlüssel werden pro Verbindung per PRAGMA aktiviert.

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT '#a855f7' CHECK (color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  icon        TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_system   INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

CREATE TABLE figures (
  id             TEXT PRIMARY KEY,
  source_key     TEXT UNIQUE,
  name           TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description    TEXT NOT NULL DEFAULT '',
  difficulty     INTEGER NOT NULL DEFAULT 1 CHECK (difficulty BETWEEN 1 AND 5),
  figure_type    TEXT NOT NULL DEFAULT 'trick'
                 CHECK (figure_type IN ('trick', 'spin', 'transition', 'floorwork', 'conditioning', 'other')),
  content_status TEXT NOT NULL DEFAULT 'reviewed' CHECK (content_status IN ('draft', 'reviewed')),
  execution      TEXT NOT NULL DEFAULT '',
  video_url      TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
) STRICT;
CREATE INDEX idx_figures_name ON figures (name COLLATE NOCASE);
CREATE INDEX idx_figures_difficulty ON figures (difficulty);
CREATE INDEX idx_figures_updated ON figures (updated_at);

CREATE TABLE figure_aliases (
  figure_id TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  alias     TEXT NOT NULL CHECK (length(trim(alias)) > 0),
  PRIMARY KEY (figure_id, alias)
) STRICT;

CREATE TABLE figure_categories (
  figure_id   TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  is_primary  INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  PRIMARY KEY (figure_id, category_id)
) STRICT;
CREATE INDEX idx_figure_categories_category ON figure_categories (category_id);
CREATE UNIQUE INDEX ux_figure_categories_primary ON figure_categories (figure_id) WHERE is_primary = 1;

CREATE TABLE tags (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE figure_tags (
  figure_id TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  tag_id    TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (figure_id, tag_id)
) STRICT;
CREATE INDEX idx_figure_tags_tag ON figure_tags (tag_id);

-- Do's, Don'ts, Sicherheitshinweise, typische Fehler, Tipps (je Art eine eigene Liste)
CREATE TABLE figure_items (
  id        TEXT PRIMARY KEY,
  figure_id TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('do', 'dont', 'safety', 'mistake', 'tip')),
  position  INTEGER NOT NULL DEFAULT 0,
  text      TEXT NOT NULL CHECK (length(trim(text)) > 0)
) STRICT;
CREATE INDEX idx_figure_items_figure ON figure_items (figure_id, kind, position);

-- Voraussetzungen: benötigte Figuren (Verweis), Griffarten und körperliche Fähigkeiten (Freitext)
CREATE TABLE figure_prerequisites (
  id                 TEXT PRIMARY KEY,
  figure_id          TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  kind               TEXT NOT NULL CHECK (kind IN ('figure', 'grip', 'skill')),
  required_figure_id TEXT REFERENCES figures (id) ON DELETE CASCADE,
  text               TEXT,
  position           INTEGER NOT NULL DEFAULT 0,
  CHECK (
    (kind = 'figure' AND required_figure_id IS NOT NULL AND required_figure_id <> figure_id AND text IS NULL)
    OR (kind <> 'figure' AND required_figure_id IS NULL AND text IS NOT NULL AND length(trim(text)) > 0)
  )
) STRICT;
CREATE INDEX idx_figure_prerequisites_figure ON figure_prerequisites (figure_id, kind, position);
CREATE UNIQUE INDEX ux_figure_prerequisites_figure
  ON figure_prerequisites (figure_id, required_figure_id) WHERE kind = 'figure';
CREATE INDEX idx_figure_prerequisites_required ON figure_prerequisites (required_figure_id);

-- Beziehungen werden nur in einer Richtung gespeichert:
--   recommended_successor  from -> to  (Vorgänger sind die Umkehrung)
--   discouraged_successor  from -> to
--   alternative / combination: symmetrisch; kanonisch from_figure_id < to_figure_id
CREATE TABLE figure_relations (
  id             TEXT PRIMARY KEY,
  from_figure_id TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  to_figure_id   TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  relation_type  TEXT NOT NULL
                 CHECK (relation_type IN ('recommended_successor', 'discouraged_successor', 'alternative', 'combination')),
  description    TEXT NOT NULL DEFAULT '',
  reason         TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  CHECK (from_figure_id <> to_figure_id),
  CHECK (relation_type NOT IN ('alternative', 'combination') OR from_figure_id < to_figure_id),
  UNIQUE (from_figure_id, to_figure_id, relation_type)
) STRICT;
CREATE INDEX idx_figure_relations_to ON figure_relations (to_figure_id, relation_type);

-- Bilder liegen als Dateien im Datenordner; die Datenbank speichert nur relative Pfade.
CREATE TABLE figure_media (
  id         TEXT PRIMARY KEY,
  figure_id  TEXT NOT NULL REFERENCES figures (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('illustration', 'photo')),
  rel_path   TEXT NOT NULL CHECK (length(rel_path) > 0 AND rel_path NOT LIKE '%..%' AND rel_path NOT LIKE '/%' AND rel_path NOT LIKE '%:%'),
  thumb_path TEXT NOT NULL CHECK (length(thumb_path) > 0 AND thumb_path NOT LIKE '%..%' AND thumb_path NOT LIKE '/%' AND thumb_path NOT LIKE '%:%'),
  sha256     TEXT NOT NULL,
  width      INTEGER NOT NULL,
  height     INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (figure_id, kind)
) STRICT;

CREATE TABLE favorites (
  figure_id  TEXT PRIMARY KEY REFERENCES figures (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

-- Volltextindex; wird von der Datenzugriffsschicht pro Figur aktualisiert.
CREATE VIRTUAL TABLE figures_fts USING fts5 (
  figure_id UNINDEXED,
  name, aliases, description, tags, categories,
  tokenize = 'unicode61 remove_diacritics 2'
);

INSERT INTO categories (id, name, description, color, icon, sort_order, is_system, created_at, updated_at) VALUES
  ('cat-flow',        'Flow',        'Fließende, verbundene Bewegungen',            '#a78bfa', 'waves',            1,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-spins',       'Spins',       'Drehungen um die Pole',                       '#c084fc', 'refresh-cw',       2,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-static',      'Static',      'Figuren an der feststehenden Pole',           '#818cf8', 'pin',              3,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-acrobatics',  'Acrobatics',  'Akrobatische Elemente',                       '#f472b6', 'sparkles',         4,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-inverts',     'Inverts',     'Überkopf-Figuren',                            '#e879f9', 'arrow-down-up',    5,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-strength',    'Strength',    'Kraftbetonte Figuren',                        '#fb7185', 'dumbbell',         6,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-flexibility', 'Flexibility', 'Beweglichkeit und Dehnung',                   '#f9a8d4', 'move-horizontal',  7,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-floorwork',   'Floorwork',   'Bewegungen am Boden',                         '#8b5cf6', 'footprints',       8,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-transitions', 'Transitions', 'Übergänge zwischen Figuren',                  '#d946ef', 'arrow-right-left', 9,  1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('cat-combos',      'Combos',      'Kombinationen mehrerer Figuren',              '#ec4899', 'link',             10, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
