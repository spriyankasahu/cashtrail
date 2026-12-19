import React from 'react';
import {
  Baby,
  Banknote,
  Briefcase,
  Building2,
  Bus,
  Car,
  CircleEllipsis,
  Coffee,
  Coins,
  CreditCard,
  Dumbbell,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Monitor,
  PawPrint,
  Plane,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Tag,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react';
import type { AccountType } from '../shared/types.ts';

export const CATEGORY_ICON_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'utensils', label: 'Food & Dining' },
  { id: 'coffee', label: 'Coffee & Cafe' },
  { id: 'shopping-cart', label: 'Groceries' },
  { id: 'shopping-bag', label: 'Shopping' },
  { id: 'home', label: 'Housing & Rent' },
  { id: 'zap', label: 'Electricity & Bills' },
  { id: 'smartphone', label: 'Phone & Internet' },
  { id: 'monitor', label: 'Subscriptions' },
  { id: 'bus', label: 'Public Transit' },
  { id: 'car', label: 'Car & Fuel' },
  { id: 'plane', label: 'Travel' },
  { id: 'heart-pulse', label: 'Health' },
  { id: 'stethoscope', label: 'Doctor & Medical' },
  { id: 'baby', label: 'Kids & Family' },
  { id: 'graduation-cap', label: 'Education' },
  { id: 'dumbbell', label: 'Fitness' },
  { id: 'film', label: 'Entertainment' },
  { id: 'gift', label: 'Gifts' },
  { id: 'paw-print', label: 'Pets' },
  { id: 'sparkles', label: 'Personal Care' },
  { id: 'briefcase', label: 'Work & Business' },
  { id: 'landmark', label: 'Banking & Tax' },
  { id: 'trending-up', label: 'Investments' },
  { id: 'coins', label: 'Income' },
  { id: 'tag', label: 'General' },
  { id: 'circle-ellipsis', label: 'Other' },
];

export function CashTrailLogo({ size = 34 }: { size?: number }) {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `cashtrail-bg-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="512" x2="512" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#047857" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${bgId})`} />
      <path
        d="M236 394 H154 C132 394 118 380 118 360 V148 C118 124 136 108 160 108 H352 C376 108 394 124 394 148 V310 C394 332 378 346 356 346 H338 L256 396 L166 344 H146"
        stroke="#FFFFFF"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g fill="#FFFFFF">
        <polygon points="204,180 318,180 306,202 204,202" />
        <polygon points="204,218 318,218 306,240 204,240" />
        <path d="M226 196 H244 C272 196 290 212 290 238 C290 264 270 282 238 286 L292 346 H260 L206 286 V264 H234 C254 264 264 254 264 240 C264 226 254 216 234 216 H226 Z" />
      </g>
    </svg>
  );
}

export function CategoryGlyph({ icon, className = 'w-4 h-4' }: { icon: string; className?: string }) {
  switch (icon) {
    case 'utensils':
      return <Utensils className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    case 'shopping-cart':
      return <ShoppingCart className={className} />;
    case 'shopping-bag':
      return <ShoppingBag className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'smartphone':
      return <Smartphone className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'plane':
      return <Plane className={className} />;
    case 'heart-pulse':
      return <HeartPulse className={className} />;
    case 'stethoscope':
      return <Stethoscope className={className} />;
    case 'baby':
      return <Baby className={className} />;
    case 'graduation-cap':
      return <GraduationCap className={className} />;
    case 'dumbbell':
      return <Dumbbell className={className} />;
    case 'film':
      return <Film className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'paw-print':
      return <PawPrint className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'monitor':
      return <Monitor className={className} />;
    case 'landmark':
      return <Landmark className={className} />;
    case 'trending-up':
      return <TrendingUp className={className} />;
    case 'coins':
      return <Coins className={className} />;
    case 'circle-ellipsis':
      return <CircleEllipsis className={className} />;
    default:
      return <Tag className={className} />;
  }
}

export function CategoryIconCircle({
  icon,
  color,
  size = 'md',
}: {
  icon: string;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const iconDims =
    size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  return (
    <span
      className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 text-white`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      <CategoryGlyph icon={icon} className={iconDims} />
    </span>
  );
}

export function AccountTypeIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: AccountType;
  className?: string;
}) {
  if (type === 'cash') return <Banknote className={className} />;
  if (type === 'credit') return <CreditCard className={className} />;
  return <Building2 className={className} />;
}
