import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ChatMessage {
  room: Types.ObjectId;
  sender: Types.ObjectId;
  content: string;
  createdAt: Date;
}

const chatSchema = new Schema<ChatMessage>(
  {
    room: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

chatSchema.index({ room: 1, createdAt: 1 });

export const ChatMessage = mongoose.model<ChatMessage>('ChatMessage', chatSchema);