import { z } from "zod";
import { storageMethods, usageSources } from "./kitchen-transactions.ts";

const occurrence=z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
const ingredients=z.array(z.object({name:z.string().trim().min(1).max(180),amount:z.string().trim().max(120)})).min(1).max(50);
export const kitchenRecipeSchema=z.object({
  version:z.string().regex(/^[a-zA-Z0-9-]{1,100}$/),name:z.string().trim().min(1).max(180),servings:z.number().int().min(1).max(100),
  verified:z.boolean(),pantryOnly:z.boolean(),ingredients,originalDiet:z.string().max(18000),avoid:z.string().max(7000),occurrence:occurrence.optional(),
}).strict();
const quantity=z.number().min(0.000001).max(1_000_000);
const portions=z.number().int().min(0).max(100);
const operation={id:z.string().uuid(),revision:z.number().int().min(0).max(2_147_483_646)};
export const kitchenCommandSchema=z.discriminatedUnion("kind",[
  z.object({...operation,kind:z.literal("cook"),session:z.string().uuid(),recipe:kitchenRecipeSchema,
    usage:z.array(z.object({index:z.number().int().min(0).max(49),source:z.enum(usageSources),quantity:quantity.optional(),unit:z.string().regex(/^[a-z ]{1,15}$/).optional()}).strict()).min(1).max(50),
    yield:z.object({prepared:portions,eaten:portions,stored:portions,discarded:portions}).strict(),
    preparedAt:z.string().datetime({offset:true}),storage:z.enum(storageMethods).optional(),promptlyStored:z.boolean(),
  }).strict(),
  z.object({...operation,kind:z.literal("leftover"),batch:z.string().uuid(),action:z.enum(["eat","discard","correct"]),portions:portions.min(1)}).strict(),
]);
export const cookingReferenceSchema=z.object({
  mealTitle:z.string().trim().min(1).max(180), mealNotes:z.string().max(10000).optional(), servings:z.number().int().min(1).max(100),
  recipeProof:z.string().max(40000).optional(), recipeMode:z.enum(["pantry-only","pantry-and-store"]).optional(),
  ingredients, occurrence:occurrence.optional(), vaultId:occurrence.optional(), originalDietaryRestrictions:z.string().max(6000).optional(),
}).strict();
export type CookingReference=z.infer<typeof cookingReferenceSchema>;
