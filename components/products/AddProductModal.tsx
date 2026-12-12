"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProductForm } from "@/components/products/ProductForm";
import type { Category, Product } from "@/types/inventory";

interface AddProductModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: Category[];
  existing: Product[];
  prefillBarcode?: string;
  onAdded: (product: Product) => void;
}

export function AddProductModal({ open, onOpenChange, categories, existing, prefillBarcode, onAdded }: AddProductModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add product</DialogTitle>
          <DialogDescription>
            {prefillBarcode ? "This barcode wasn't in your inventory yet." : "Every product gets a printable label automatically."}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <ProductForm
            categories={categories}
            existing={existing}
            prefillBarcode={prefillBarcode}
            onCancel={() => onOpenChange(false)}
            onSaved={(p) => {
              onAdded(p);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
