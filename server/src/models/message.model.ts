import mongoose, { Schema, Document } from 'mongoose';

export interface Message {
  id: string;
  roomId: string;
  senderId: string;
  senderName?: string;
  senderRole?: string;
  text: string;
  createdAt: string;
}

const messageSchema = new Schema({
  roomId: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
  senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  senderName: { type: String },
  senderRole: { type: String },
  text: { type: String, required: true, trim: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

messageSchema.methods.toInterface = function(): Message {
  return {
    id: this._id.toString(),
    roomId: this.roomId,
    senderId: this.senderId,
    senderName: this.senderName,
    senderRole: this.senderRole,
    text: this.text,
    createdAt: this.createdAt.toISOString(),
  };
};

export const MessageModel = mongoose.model<Message>('Message', messageSchema);