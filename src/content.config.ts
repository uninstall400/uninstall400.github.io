import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const posts = defineCollection({
  loader: glob({ base: "./src/content/posts", pattern: "**/*.{md,mdx}" }),
  schema: z.object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(240).optional(),
    publishedAt: z.coerce.date(),
    tags: z.array(z.string().trim().min(1)).default([]),
    draft: z.boolean().default(false),
    lang: z.enum(["zh", "ja", "en"]).default("zh")
  })
});

export const collections = { posts };
