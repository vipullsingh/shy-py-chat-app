-- Community: find messages still waiting for delivery without scanning whole
-- conversations (sent → delivered when the receiver next opens the chat list).
create index messages_sent_idx on messages (conversation_id) where status = 'sent';
