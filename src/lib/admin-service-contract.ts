import { z } from 'zod';
import { serviceHighlightsSchema, serviceWorkflowStepsSchema } from './structured-content.ts';
import { adminProductGalleryConfigurationSchema, adminProductInitialGalleryConfigurationSchema } from './admin-product-contract.ts';

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
const fields = {
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  nameAr: z.string().trim().min(1).max(200), nameEn: z.string().trim().min(1).max(200),
  descriptionAr: z.string().trim().min(1).max(10000), descriptionEn: z.string().trim().min(1).max(10000),
  shortDescriptionAr: optionalText(1000), shortDescriptionEn: optionalText(1000),
  highlights: serviceHighlightsSchema.optional(), workflowSteps: serviceWorkflowStepsSchema.optional(),
  isFeatured: z.boolean().optional(), isActive: z.boolean().optional(), sortOrder: z.number().int().min(0).max(10000).optional(),
};
export const adminServiceCreateSchema = z.object({ ...fields, galleryConfiguration: adminProductInitialGalleryConfigurationSchema.optional() }).strict();
export const adminServiceUpdateSchema = z.object(fields).partial().extend({ id: z.uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }), galleryConfiguration: adminProductGalleryConfigurationSchema.optional() }).strict().refine((value) => Object.keys(value).some((key) => key !== 'id' && key !== 'expectedUpdatedAt'), 'At least one editable field is required.');
