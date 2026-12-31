import React, { useState } from 'react';
import { Coffee, CupSoda, Droplets, Cookie, Croissant, Sparkles } from 'lucide-react';

interface ProductVisualProps {
  imageUrl: string | null;
  visualKey: string;
  alt: string;
  className?: string;
}

const ART_STYLES: Record<string, { bg: string; iconColor: string; label: string; glyph: React.ReactNode }> = {
  black_tea: {
    bg: 'from-[#3a2618] via-[#59351e] to-[#2b1a10]',
    iconColor: 'text-[#E7C286]',
    label: 'Ilam Leaf',
    glyph: <Coffee className="h-9 w-9 stroke-[1.4]" />,
  },
  lemon_tea: {
    bg: 'from-[#9f6e20] via-[#b8862e] to-[#7c5316]',
    iconColor: 'text-[#FDF4DC]',
    label: 'Fresh Lemon',
    glyph: <Sparkles className="h-9 w-9 stroke-[1.4]" />,
  },
  ginger_tea: {
    bg: 'from-[#6f472c] via-[#95603D] to-[#583620]',
    iconColor: 'text-[#F8EBDA]',
    label: 'Fresh Ginger',
    glyph: <Coffee className="h-9 w-9 stroke-[1.4]" />,
  },
  black_coffee: {
    bg: 'from-[#1f1c19] via-[#2f2822] to-[#171412]',
    iconColor: 'text-[#D6A65D]',
    label: 'Himalayan Roast',
    glyph: <Coffee className="h-9 w-9 stroke-[1.4]" />,
  },
  milk_coffee: {
    bg: 'from-[#5c402c] via-[#7c583d] to-[#473021]',
    iconColor: 'text-[#F8F5EE]',
    label: 'Arabica Latte',
    glyph: <Coffee className="h-9 w-9 stroke-[1.4]" />,
  },
  cold_coffee: {
    bg: 'from-[#174A3A] via-[#235c49] to-[#10382C]',
    iconColor: 'text-[#EFE4CE]',
    label: 'Chilled Brew',
    glyph: <CupSoda className="h-9 w-9 stroke-[1.4]" />,
  },
  mineral_water: {
    bg: 'from-[#284b54] via-[#34626d] to-[#1e383f]',
    iconColor: 'text-[#E3F4F6]',
    label: '1L Chilled',
    glyph: <Droplets className="h-9 w-9 stroke-[1.4]" />,
  },
  cookies: {
    bg: 'from-[#7d5232] via-[#95603D] to-[#613e25]',
    iconColor: 'text-[#FBF3E4]',
    label: 'House Baked',
    glyph: <Cookie className="h-9 w-9 stroke-[1.4]" />,
  },
  bun_maska: {
    bg: 'from-[#8c6239] via-[#a67647] to-[#6c4828]',
    iconColor: 'text-[#FFF6E5]',
    label: 'Toasted Butter',
    glyph: <Croissant className="h-9 w-9 stroke-[1.4]" />,
  },
};

export const ProductVisual: React.FC<ProductVisualProps> = ({
  imageUrl,
  visualKey,
  alt,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }

  const art = ART_STYLES[visualKey] || {
    bg: 'from-[#174A3A] to-[#10382C]',
    iconColor: 'text-[#D6A65D]',
    label: 'Chiya Godam',
    glyph: <Coffee className="h-9 w-9 stroke-[1.4]" />,
  };

  return (
    <div
      className={`relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br ${art.bg} ${art.iconColor} ${className}`}
      aria-label={alt}
    >
      <div className="rounded-full border border-white/15 bg-white/5 p-3.5">{art.glyph}</div>
      <span className="mt-2.5 text-[11px] font-medium tracking-wide opacity-85">{art.label}</span>
    </div>
  );
};
