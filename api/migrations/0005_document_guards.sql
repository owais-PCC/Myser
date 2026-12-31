-- Second line of defence for invoices, bills and payments (ADR-013, ADR-027).
CREATE TRIGGER documents_start_draft BEFORE INSERT ON documents
WHEN NEW.status <> 'draft' OR NEW.entry_id IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'document must start as a draft'); END;
--> statement-breakpoint
CREATE TRIGGER documents_change BEFORE UPDATE ON documents
BEGIN
  SELECT RAISE(ABORT, 'document changed meanwhile') WHERE NEW.revision <> OLD.revision + 1;
  SELECT RAISE(ABORT, 'issued document is immutable')
   WHERE NEW.id IS NOT OLD.id OR NEW.entity_id IS NOT OLD.entity_id OR NEW.type IS NOT OLD.type
      OR (OLD.status = 'draft' AND NEW.status = 'void')
      OR (OLD.status <> 'draft' AND (OLD.status <> 'issued' OR NEW.status <> 'void'
        OR NEW.number IS NOT OLD.number OR NEW.contact_id IS NOT OLD.contact_id
        OR NEW.issue_date IS NOT OLD.issue_date OR NEW.due_date IS NOT OLD.due_date
        OR NEW.currency IS NOT OLD.currency OR NEW.tax_inclusive IS NOT OLD.tax_inclusive
        OR NEW.subtotal_minor IS NOT OLD.subtotal_minor OR NEW.tax_minor IS NOT OLD.tax_minor
        OR NEW.total_minor IS NOT OLD.total_minor OR NEW.notes IS NOT OLD.notes OR NEW.entry_id IS NOT OLD.entry_id));
  SELECT RAISE(ABORT, 'posting does not match the document')
   WHERE OLD.status = 'draft' AND NEW.status = 'issued'
     AND NOT EXISTS (SELECT 1 FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
                      WHERE e.id = NEW.entry_id AND e.status = 'posted' AND e.kind = NEW.type AND e.entry_date = NEW.issue_date
                        AND l.contact_id = NEW.contact_id AND ABS(l.amount_minor) = NEW.total_minor);
  SELECT RAISE(ABORT, 'document has payments')
   WHERE NEW.status = 'void' AND EXISTS (SELECT 1 FROM allocations WHERE document_id = NEW.id);
  SELECT RAISE(ABORT, 'voided document still has its posting')
   WHERE NEW.status = 'void' AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE reverses_entry_id = NEW.entry_id);
END;
--> statement-breakpoint
CREATE TRIGGER documents_no_delete BEFORE DELETE ON documents
WHEN OLD.status <> 'draft' AND (SELECT status FROM entities WHERE id = OLD.entity_id) <> 'purging'
BEGIN SELECT RAISE(ABORT, 'issued document is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER document_lines_insert BEFORE INSERT ON document_lines
WHEN (SELECT status FROM documents WHERE id = NEW.document_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'issued document is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER document_lines_no_update BEFORE UPDATE ON document_lines
BEGIN SELECT RAISE(ABORT, 'document lines are replaced, never updated'); END;
--> statement-breakpoint
CREATE TRIGGER document_lines_delete BEFORE DELETE ON document_lines
WHEN (SELECT status FROM documents WHERE id = OLD.document_id) <> 'draft'
 AND (SELECT status FROM entities WHERE id = OLD.entity_id) <> 'purging'
BEGIN SELECT RAISE(ABORT, 'issued document is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER allocations_insert BEFORE INSERT ON allocations
BEGIN
  SELECT RAISE(ABORT, 'document cannot be paid')
   WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = NEW.document_id AND d.status = 'issued'
                      AND d.total_minor >= NEW.amount_minor + (SELECT COALESCE(SUM(amount_minor), 0) FROM allocations WHERE document_id = d.id));
  SELECT RAISE(ABORT, 'allocation needs a payment that covers it')
   WHERE NOT EXISTS (SELECT 1 FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
                       JOIN documents d ON d.id = NEW.document_id
                      WHERE e.id = NEW.source_entry_id AND e.status = 'posted' AND e.kind = 'payment' AND l.contact_id = d.contact_id
                        AND ABS(l.amount_minor) >= NEW.amount_minor + (SELECT COALESCE(SUM(amount_minor), 0) FROM allocations WHERE source_entry_id = e.id))
      OR EXISTS (SELECT 1 FROM journal_entries WHERE reverses_entry_id = NEW.source_entry_id);
END;
--> statement-breakpoint
CREATE TRIGGER allocations_no_update BEFORE UPDATE ON allocations
BEGIN SELECT RAISE(ABORT, 'allocations are never updated'); END;
