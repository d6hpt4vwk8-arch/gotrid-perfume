-- AlterTable
ALTER TABLE "Product" ADD COLUMN "facetTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
