import mongoose from "mongoose";
import { model, models, Schema, type InferSchemaType } from "mongoose";

const handmadeEventSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    startTime: {
      type: String,
      trim: true,
      default: "",
      maxlength: 5,
    },
    endTime: {
      type: String,
      trim: true,
      default: "",
      maxlength: 5,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    coordinates: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 4000,
    },
    imageUrl: {
      type: String,
      trim: true,
      default: "",
      maxlength: 600,
    },
    website: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  },
);

handmadeEventSchema.index({ startDate: 1, endDate: 1 });
handmadeEventSchema.index({ name: 1 });
handmadeEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type HandmadeEventDocument = InferSchemaType<typeof handmadeEventSchema>;

const cachedHandmadeEventModel = models.HandmadeEvent;

// Next.js can keep a previously compiled Mongoose model alive during hot reload.
// If that model predates these fields, strict updates silently discard them.
if (
  cachedHandmadeEventModel &&
  (!cachedHandmadeEventModel.schema.path("description") ||
    !cachedHandmadeEventModel.schema.path("imageUrl"))
) {
  mongoose.deleteModel("HandmadeEvent");
}

export const HandmadeEventModel =
  models.HandmadeEvent || model("HandmadeEvent", handmadeEventSchema);
