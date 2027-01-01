-- Two people changing one estimate, or changing it while an invoice is made from it (ADR-036).
CREATE TRIGGER estimates_change BEFORE UPDATE ON estimates
BEGIN
  SELECT RAISE(ABORT, 'document changed meanwhile')
   WHERE NEW.revision <> OLD.revision + 1 OR EXISTS (SELECT 1 FROM documents WHERE estimate_id = OLD.id AND status <> 'void');
END;
