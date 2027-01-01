-- A statement line stands for one entry, which moved exactly that money on that account (ADR-037).
-- A correction may take over the line of the entry it replaces.
CREATE TRIGGER bank_lines_link BEFORE UPDATE OF entry_id ON bank_lines WHEN NEW.entry_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'bank line already handled')
   WHERE OLD.ignored OR (OLD.entry_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = NEW.entry_id AND replaces_entry_id = OLD.entry_id));
  SELECT RAISE(ABORT, 'bank line differs from entry')
   WHERE NOT EXISTS (SELECT 1 FROM journal_lines WHERE entry_id = NEW.entry_id AND account_id = NEW.account_id AND amount_minor = NEW.amount_minor)
      OR EXISTS (SELECT 1 FROM journal_entries WHERE reverses_entry_id = NEW.entry_id);
END;
--> statement-breakpoint
CREATE TRIGGER bank_lines_immutable BEFORE UPDATE ON bank_lines
WHEN NEW.account_id <> OLD.account_id OR NEW.date <> OLD.date OR NEW.amount_minor <> OLD.amount_minor OR NEW.description <> OLD.description
BEGIN
  SELECT RAISE(ABORT, 'bank line is immutable');
END;
