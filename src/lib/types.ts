export type Profile = {
  id: string;
  username: string;
  full_name: string;
  avatar_color: string;
  status: string;
  created_at: string;
};

export type Channel = {
  id: string;
  name: string;
  description: string;
  is_private: boolean;
  is_dm: boolean;
  is_default: boolean;
  created_by: string | null;
  created_at: string;
};

export type Attachment = {
  url: string;
  name: string;
  type: string;
  size: number;
};

export type Message = {
  id: string;
  channel_id: string;
  user_id: string;
  parent_id: string | null;
  content: string;
  attachment: Attachment | null;
  edited_at: string | null;
  created_at: string;
};

export type Reaction = {
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
};

export type Task = {
  id: string;
  channel_id: string;
  title: string;
  status: "todo" | "doing" | "done";
  assignee_id: string | null;
  created_by: string | null;
  due_date: string | null;
  created_at: string;
};

/** A channel the signed-in person belongs to, with sidebar extras. */
export type MyChannel = Channel & {
  last_read_at: string;
  unread: number;
  dmUserId?: string; // the other person in a DM (or me, for a note-to-self)
};
