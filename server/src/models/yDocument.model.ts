import mongoose, { Schema, Document, Types } from 'mongoose';

/**
 * One Yjs document per room.
 *
 * `content` holds the full Yjs state (Y.encodeStateAsUpdate(doc) → Buffer).
 * We write it on every remote update, debounced, so:
 *   - a reconnecting client loads state from Mongo (REST /yjs/:roomId/state)
 *   - a late-joining client gets the full document, not just diffs
 *
 * Why not just rely on the live socket? If the last client leaves,
 * no one is broadcasting updates. Mongo is the durable source of truth;
 * the socket is just a live-sync channel on top of it.
 */
export interface YDocumentDocument extends Document {
  roomId: Types.ObjectId;
  content: Buffer; // Y.encodeStateAsUpdate(doc)
  updatedAt: Date;
}

const yDocumentSchema = new Schema<YDocumentDocument>(
  {
    roomId: {
      type: Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      unique: true,
    },
    content: { type: Buffer, default: () => Buffer.alloc(0) },
  },
  { timestamps: { createdAt: false, updatedAt: true } }
);

export const YDocument = mongoose.model<YDocumentDocument>('YDocument', yDocumentSchema);
