"use client";

import React from "react";
import {
  AlertTriangle,
  Cable,
  Camera,
  CreditCard,
  Monitor,
  Printer,
  QrCode,
  Ruler,
  Sparkles,
  Tag,
  Truck,
  Wrench,
} from "lucide-react";
import { ProductionCustomTagIconKey } from "@/lib/production/customTags";

export function ProductionCustomTagIcon({
  iconKey,
  className = "w-3 h-3 shrink-0",
}: {
  iconKey?: ProductionCustomTagIconKey | string;
  className?: string;
}) {
  switch (iconKey) {
    case "wrench":
      return <Wrench className={className} />;
    case "qr":
      return <QrCode className={className} />;
    case "camera":
      return <Camera className={className} />;
    case "cable":
      return <Cable className={className} />;
    case "pinpad":
      return <CreditCard className={className} />;
    case "monitor":
      return <Monitor className={className} />;
    case "printer":
      return <Printer className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "alert":
      return <AlertTriangle className={className} />;
    case "truck":
      return <Truck className={className} />;
    case "ruler":
      return <Ruler className={className} />;
    case "tag":
    default:
      return <Tag className={className} />;
  }
}
