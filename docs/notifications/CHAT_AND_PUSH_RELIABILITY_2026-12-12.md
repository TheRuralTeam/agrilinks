# Chat and Web Push reliability remediation — 2026-12-12

## Production evidence before the change

- The production messages table enforces the agrilink-e2ee: envelope prefix.
- notify_message_sent() previously copied NEW.content into the notification preview. That field contains the encrypted envelope, not plaintext.
- update_conversation_on_message() previously copied NEW.content into conversations.last_message, exposing an opaque encrypted envelope to the conversation list.
- ConversationsList.tsx used a comma-separated filter for user_id and participant_id. Postgres Changes accepts a single filter expression per listener; the OR-style expression is not a valid way to subscribe to both participant columns.
- The UI read conversations.unread_count, a shared column on a two-party conversation row. A shared count cannot accurately represent each participant's unread messages.
- Production observations showed message notifications failing with HTTP_403, while other notification types were dispatched. All inspected push endpoints were FCM endpoints. The existing diagnostic stored only the HTTP status, so the provider's safe machine-readable reason was not available.

## Changes in this PR

1. Message push notifications use generic text and retain only routing metadata (conversation_id, message and sender identifiers). They never read or expose encrypted message content.
2. Conversation previews are set server-side to 🔒 Mensagem encriptada; the database no longer copies the ciphertext envelope into last_message.
3. get_my_unread_message_counts() calculates unread counts from messages.receiver_id = auth.uid() and read = false, under SECURITY INVOKER and normal RLS. The result is per authenticated user, not shared between participants.
4. The conversation list uses the per-user RPC and subscribes to conversation changes without an invalid OR-like filter. It also refreshes on message inserts/read updates for the current recipient.
5. The client no longer races the database trigger by issuing a second conversation-preview update after sending a message.
6. Push failure diagnostics now retain only provider status and errorCode fields, sanitized to a strict identifier character set. Provider message bodies, endpoints, tokens and subscription keys are not persisted.

## Deployment and validation boundaries

- This PR does not execute a production migration or deploy an Edge Function.
- It does not insert, update, delete, or replay real messages, notifications, subscriptions, orders, payments, or queue rows.
- CI must pass TypeScript, unit tests, migration replay, and SQL migration audit before merge.
- After merge, apply the migration through the normal production migration process and deploy dispatch-push-notification from the merged main branch.
- Then validate with the two existing authenticated accounts: send one user-authored message, confirm it decrypts on both ends, confirm the conversation preview is generic, confirm unread count increments only for the recipient and returns to zero after opening, and inspect the new provider diagnostic if Push returns 403.
- Do not retry old failed message queue rows automatically. A new real message is the controlled end-to-end validation event.
- A successful Edge Function HTTP response or queue state is not proof of device display; the recipient must confirm receipt on the target device.

## Known unresolved item

The root cause of the historical FCM HTTP_403 is not yet established. The new diagnostic instrumentation is designed to distinguish provider reasons such as sender mismatch or authorization failure without logging sensitive payloads. Do not rotate VAPID keys again until the provider reason has been captured and the public/private pair has been independently verified.
