"use client";

import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ExternalLink, Package, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StockPanel } from "@/components/items/StockPanel";
import { stockTone } from "@/components/dashboard/StockBar";
import { cn, formatPeso } from "@/lib/utils";
import { isLowStock, type Product } from "@/types/inventory";

interface ProductCardOverlayProps {
  product: Product | null;
  onClose: () => void;
  onChanged: (updated: Product) => void;
}

/** Bottom sheet shown after scanning a retail barcode: quick stock in/out plus "Open item". */
export function ProductCardOverlay({ product, onClose, onChanged }: ProductCardOverlayProps) {
  const tone = product ? stockTone(product.quantity_on_hand, product.reorder_level) : "ok";
  return (
    <AnimatePresence>
      {product && (
        <>
          <motion.div
            className="absolute inset-0 z-20 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="absolute bottom-0 left-0 right-0 z-30 max-h-full overflow-y-auto px-4 pb-6"
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 350, damping: 30 }}
          >
            <Card className="overflow-hidden border-border">
              <CardContent className="p-5">
                <div className="mb-4 flex items-start justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                      <Package className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold leading-tight">{product.product_name}</h2>
                      <p className="truncate text-xs text-muted-foreground">{product.sku ? `SKU: ${product.sku}` : `Barcode: ${product.barcode}`}</p>
                    </div>
                  </div>
                  <button onClick={onClose} aria-label="Close" className="rounded-full p-1 text-muted-foreground hover:text-foreground">
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Unit price</p>
                    <p className="text-xl font-bold">{formatPeso(product.unit_price)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isLowStock(product) && <Badge variant="destructive">Low stock</Badge>}
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">In stock</p>
                      <p className={cn("text-xl font-bold tabular-nums", tone === "low" ? "text-red-400" : tone === "warn" ? "text-amber-400" : "text-emerald-400")}>
                        {product.quantity_on_hand}
                      </p>
                    </div>
                  </div>
                </div>

                <StockPanel product={product} compact onChanged={(p) => onChanged(p)} />

                <Button asChild variant="ghost" className="mt-3 w-full">
                  <Link href={`/items/${product.product_id}`}>
                    <ExternalLink className="mr-1.5 h-4 w-4" /> Open item
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
