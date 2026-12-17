BEGIN;

ALTER TABLE private.payment_recipient_custody_events
  DROP CONSTRAINT IF EXISTS payment_recipient_custody_events_event_type_check;

ALTER TABLE private.payment_recipient_custody_events
  ADD CONSTRAINT payment_recipient_custody_events_event_type_check
  CHECK (event_type = ANY (ARRAY[
    'configured',
    'resubmitted',
    'approved',
    'rejected',
    'needs_information',
    'suspended',
    'reopened',
    'first_review_approve',
    'first_review_reject',
    'first_review_needs_information',
    'first_review_suspend',
    'second_review_approve',
    'second_review_reject',
    'suspension_suspend'
  ]::text[]));

COMMENT ON CONSTRAINT payment_recipient_custody_events_event_type_check
  ON private.payment_recipient_custody_events IS
  'Allows initial and resubmitted custody configuration events, each stage of the independent two-review workflow, and suspension history.';

COMMIT;
