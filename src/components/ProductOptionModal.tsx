import React, { useState, useEffect } from 'react';
import { X, Minus, Plus } from 'lucide-react';
import type { Product, SelectedOptionSnapshot } from '../types/domain';
import { formatNPR } from '../lib/money';
import { SUGAR_OPTIONS, TEA_MODIFIER_OPTIONS, t } from '../lib/i18n';
import { useApp } from '../context/AppContext';
import { ProductVisual } from './ProductVisual';

interface ProductOptionModalProps {
  product: Product | null;
  onClose: () => void;
  onAdd: (payload: {
    product: Product;
    quantity: number;
    options: SelectedOptionSnapshot[];
    notes: string;
  }) => void;
}

export const ProductOptionModal: React.FC<ProductOptionModalProps> = ({ product, onClose, onAdd }) => {
  const { language, mode } = useApp();
  const [sugarId, setSugarId] = useState<string>('sugar_normal');
  const [modifiers, setModifiers] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    setSugarId('sugar_normal');
    setModifiers([]);
    setQuantity(1);
    setNotes('');
  }, [product?.id]);

  if (!product) return null;

  const toggleMod = (id: string) => {
    setModifiers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirm = () => {
    const selected: SelectedOptionSnapshot[] = [];
    if (product.supportsSugarOptions) {
      const s = SUGAR_OPTIONS.find((o) => o.id === sugarId);
      if (s) {
        selected.push({
          groupId: 'sugar',
          optionId: s.id,
          label: s.label,
          labelNe: s.labelNe,
          priceDeltaPaisa: s.priceDeltaPaisa,
        });
      }
    }
    if (product.supportsTeaOptions) {
      for (const mId of modifiers) {
        const m = TEA_MODIFIER_OPTIONS.find((o) => o.id === mId);
        if (m) {
          selected.push({
            groupId: 'modifier',
            optionId: m.id,
            label: m.label,
            labelNe: m.labelNe,
            priceDeltaPaisa: m.priceDeltaPaisa,
          });
        }
      }
    }
    onAdd({
      product,
      quantity,
      options: selected,
      notes: mode === 'shared-demo' ? '' : notes.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="relative h-48 shrink-0">
          <ProductVisual
            imageUrl={product.imageUrl}
            visualKey={product.visualKey}
            alt={product.name}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customization"
            className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#202824] shadow-md hover:bg-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xl font-semibold text-[#202824]">
                {language === 'ne' ? product.nameNe : product.name}
              </h3>
              <p className="mt-1 text-sm text-stone-600 leading-relaxed">
                {language === 'ne' ? product.descriptionNe : product.description}
              </p>
            </div>
            <span className="font-mono text-lg font-semibold text-[#174A3A] tabular-nums shrink-0">
              {formatNPR(product.pricePaisa)}
            </span>
          </div>

          {product.supportsSugarOptions && (
            <div>
              <p className="text-sm font-semibold text-[#202824] mb-2.5">
                {t(language, 'Sugar preference', 'चिनीको मात्रा')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SUGAR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSugarId(opt.id)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-medium transition-colors text-left ${
                      sugarId === opt.id
                        ? 'border-[#174A3A] bg-[#174A3A]/8 text-[#174A3A]'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {language === 'ne' ? opt.labelNe : opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {product.supportsTeaOptions && (
            <div>
              <p className="text-sm font-semibold text-[#202824] mb-2.5">
                {t(language, 'Preparation style', 'तयारी स्वाद')}
              </p>
              <div className="flex flex-wrap gap-2">
                {TEA_MODIFIER_OPTIONS.map((opt) => {
                  const active = modifiers.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleMod(opt.id)}
                      className={`min-h-[42px] rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
                        active
                          ? 'border-[#174A3A] bg-[#174A3A] text-white'
                          : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      {language === 'ne' ? opt.labelNe : opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'shared-demo' ? (
            <p className="text-xs text-stone-500">
              {t(
                language,
                'Free-text notes are disabled in the public sandbox. Use the preset options above.',
                'सार्वजनिक डेमोमा खुला नोट बन्द छ। माथिको विकल्पहरू छान्नुहोस्।'
              )}
            </p>
          ) : (
            <div>
              <label htmlFor="item-notes" className="block text-sm font-semibold text-[#202824] mb-1.5">
                {t(language, 'Special instructions (optional)', 'विशेष निर्देशन (ऐच्छिक)')}
              </label>
              <input
                id="item-notes"
                type="text"
                maxLength={120}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t(language, 'e.g. Extra hot, serve first', 'जस्तै: धेरै तातो')}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-[#174A3A] focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="border-t border-stone-200 bg-[#F8F5EE] p-4 flex items-center gap-3 pb-safe">
          <div className="flex items-center rounded-xl border border-stone-300 bg-white">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="flex h-11 w-11 items-center justify-center text-[#202824] hover:bg-stone-50 rounded-l-xl"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center font-mono text-sm font-semibold tabular-nums">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(50, q + 1))}
              aria-label="Increase quantity"
              className="flex h-11 w-11 items-center justify-center text-[#202824] hover:bg-stone-50 rounded-r-xl"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 min-h-[46px] rounded-xl bg-[#174A3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#10382C] transition-colors flex items-center justify-between"
          >
            <span>{t(language, 'Add to order', 'अर्डरमा थप्नुहोस्')}</span>
            <span className="font-mono tabular-nums">{formatNPR(product.pricePaisa * quantity)}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
