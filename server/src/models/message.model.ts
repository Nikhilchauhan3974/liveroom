import mongoose, { Schema, Document, Types } from 'mongoose';

export interface MessageDocument extends Document {
  roomId: Types.ObjectId;
  senderId: Types.ObjectId;
  /** Denormalized at create time so history reads don't require population. */
  senderName?: string;
  senderRole?: string;
  text: string;
  createdAt: Date;
}

const messageSchema = new Schema<MessageDocument>(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String },
    senderRole: { type: String },
    text: { type: String, required: true, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Message = mongoose.model<MessageDocument>('Message', messageSchema);
