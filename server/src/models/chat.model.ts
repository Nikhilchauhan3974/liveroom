import { Schema, model, Types, type HydratedDocument, type Model } from 'mongoose';

export interface ChatMessage {
  /** ObjectId of the Room this message belongs to. */
  room: Types.ObjectId;
  /** ObjectId of the sender (ref: User). */
  sender: Types.ObjectId;
  content: string;
  createdAt: Date;
}

export type ChatMessageDocument = HydratedDocument<ChatMessage>;

const chatSchema = new Schema<ChatMessage, Model<ChatMessage>>(
  {
    room: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

/** Composite index: fetching a room's chat history is one indexed scan. */
chatSchema.index({ room: 1, createdAt: 1 });

export const ChatMessage = model<ChatMessage>('ChatMessage', chatSchema);
