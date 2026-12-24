import mongoose, { Schema, Document, Types } from 'mongoose';

export interface MessageDocument extends Document {
  roomId: Types.ObjectId;
  senderId: Types.ObjectId;
  text: string;
  createdAt: Date;
}

const messageSchema = new Schema<MessageDocument>(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Message = mongoose.model<MessageDocument>('Message', messageSchema);
