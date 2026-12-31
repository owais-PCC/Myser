-- Second line of defence for the ledger (ADR-013). The posting service checks all of
-- this first and returns readable errors; a guard firing means a bug or a race.
CREATE TRIGGER entries_start_pending BEFORE INSERT ON journal_entries
WHEN NEW.status <> 'pending'
BEGIN SELECT RAISE(ABORT, 'entry must be inserted as pending'); END;
--> statement-breakpoint
CREATE TRIGGER entries_post BEFORE UPDATE OF status ON journal_entries
WHEN OLD.status = 'pending' AND NEW.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'entry needs at least two lines')
   WHERE (SELECT COUNT(*) FROM journal_lines WHERE entry_id = NEW.id) < 2;
  SELECT RAISE(ABORT, 'entry does not balance')
   WHERE (SELECT SUM(base_minor) FROM journal_lines WHERE entry_id = NEW.id) <> 0;
  SELECT RAISE(ABORT, 'line date differs from entry date')
   WHERE EXISTS (SELECT 1 FROM journal_lines
                  WHERE entry_id = NEW.id AND entry_date <> NEW.entry_date);
  SELECT RAISE(ABORT, 'base-currency line has two different amounts')
   WHERE EXISTS (SELECT 1 FROM journal_lines l
                   JOIN accounts a ON a.id = l.account_id
                   JOIN entities e ON e.id = l.entity_id
                  WHERE l.entry_id = NEW.id AND a.currency = e.base_currency
                    AND l.amount_minor <> l.base_minor);
  SELECT RAISE(ABORT, 'period is locked')
   WHERE EXISTS (SELECT 1 FROM entities
                  WHERE id = NEW.entity_id AND NEW.entry_date <= locked_through);
  SELECT RAISE(ABORT, 'only a posted, non-reversal entry can be reversed')
   WHERE NEW.reverses_entry_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM journal_entries
                      WHERE id = NEW.reverses_entry_id
                        AND status = 'posted' AND kind <> 'reversal');
  SELECT RAISE(ABORT, 'reversal does not cancel the original')
   WHERE NEW.reverses_entry_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM journal_lines
                  WHERE entry_id IN (NEW.id, NEW.reverses_entry_id)
                  GROUP BY account_id, contact_id, tax_rate_id, tax_role
                 HAVING SUM(amount_minor) <> 0 OR SUM(base_minor) <> 0);
END;
--> statement-breakpoint
-- payee, contact on the header, description and notes stay editable (audited).
CREATE TRIGGER entries_immutable BEFORE UPDATE ON journal_entries
WHEN OLD.status = 'posted' AND (
     NEW.id IS NOT OLD.id OR NEW.entity_id IS NOT OLD.entity_id
  OR NEW.entry_no IS NOT OLD.entry_no OR NEW.entry_date IS NOT OLD.entry_date
  OR NEW.kind IS NOT OLD.kind OR NEW.status IS NOT OLD.status
  OR NEW.reverses_entry_id IS NOT OLD.reverses_entry_id
  OR NEW.replaces_entry_id IS NOT OLD.replaces_entry_id
  OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
  OR NEW.posted_at IS NOT OLD.posted_at)
BEGIN SELECT RAISE(ABORT, 'posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER entries_no_delete BEFORE DELETE ON journal_entries
WHEN OLD.status = 'posted'
 AND (SELECT status FROM entities WHERE id = OLD.entity_id) <> 'purging'
BEGIN SELECT RAISE(ABORT, 'posted entry cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER lines_only_while_pending BEFORE INSERT ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE id = NEW.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER lines_no_update BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'journal lines are never updated'); END;
--> statement-breakpoint
CREATE TRIGGER lines_no_delete BEFORE DELETE ON journal_lines
WHEN (SELECT status FROM entities WHERE id = OLD.entity_id) <> 'purging'
BEGIN SELECT RAISE(ABORT, 'journal lines are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
WHEN (SELECT status FROM entities WHERE id = OLD.entity_id) <> 'purging'
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
