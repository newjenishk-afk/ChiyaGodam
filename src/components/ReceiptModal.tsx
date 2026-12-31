import React, { useState } from 'react';
import { Printer, Download, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import type { Bill, Payment, ShopSettings, CustomerCredit } from '../types/domain';
import { formatNPR } from '../lib/money';
import { formatKathmanduDateTime } from '../lib/dates';
import { labelPaymentMethod } from '../lib/i18n';
import { useApp } from '../context/AppContext';

interface ReceiptModalProps {
  open: boolean;
  onClose: () => void;
  shop: ShopSettings;
  bill: Bill;
  payment?: Payment | null;
  credit?: CustomerCredit | null;
  isDraft?: boolean;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  open,
  onClose,
  shop,
  bill,
  payment,
  credit,
  isDraft = false,
}) => {
  const { language } = useApp();
  const [paper, setPaper] = useState<'80mm' | '58mm' | 'a4'>('80mm');

  if (!open) return null;

  const downloadPdf = () => {
    const widthMm = paper === '58mm' ? 58 : paper === '80mm' ? 80 : 210;
    const heightMm = paper === 'a4' ? 297 : Math.max(150, 95 + bill.items.length * 8);
    const doc = new jsPDF({ unit: 'mm', format: [widthMm, heightMm] });
    const left = paper === 'a4' ? 18 : 5;
    const right = widthMm - left;
    let y = paper === 'a4' ? 20 : 10;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paper === 'a4' ? 16 : 11);
    doc.text(shop.shopName, widthMm / 2, y, { align: 'center' });
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(paper === 'a4' ? 9 : 7.5);
    doc.text(shop.address, widthMm / 2, y, { align: 'center' });
    y += 4;
    doc.text(shop.phone, widthMm / 2, y, { align: 'center' });
    y += 6;

    doc.setFont('helvetica', 'bold');
    doc.text(
      isDraft
        ? 'UNPAID DRAFT BILL'
        : credit && credit.status === 'outstanding'
        ? (credit.paidUpfrontPaisa || 0) > 0
          ? 'PARTIAL PAYMENT · UDHARO'
          : 'UDHARO CREDIT BILL'
        : 'RECEIPT',
      widthMm / 2,
      y,
      { align: 'center' }
    );
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.text(`Bill: ${bill.billNumber}`, left, y);
    doc.text(bill.tableName, right, y, { align: 'right' });
    y += 4;
    doc.text(`Date: ${formatKathmanduDateTime(bill.createdAt, 'en')}`, left, y);
    y += 4;
    if (payment) {
      doc.text(`Receipt: ${payment.receiptNumber}`, left, y);
      y += 4;
    }
    if (credit) {
      doc.text(`Credit: ${credit.creditNumber} (${credit.customerRef})`, left, y);
      y += 4;
      if (credit.customerPhone) {
        doc.text(`Phone: ${credit.customerPhone}`, left, y);
        y += 4;
      }
      if (credit.dueDate) {
        doc.text(`Due: ${credit.dueDate}`, left, y);
        y += 4;
      }
    }
    doc.text(`Cashier: ${bill.issuedByName}`, left, y);
    y += 5;
    doc.line(left, y, right, y);
    y += 4;

    for (const item of bill.items) {
      doc.text(`${item.quantity}x ${item.productName}`, left, y);
      doc.text(formatNPR(item.lineTotalPaisa), right, y, { align: 'right' });
      y += 4;
    }

    doc.line(left, y, right, y);
    y += 4.5;
    doc.text('Subtotal', left, y);
    doc.text(formatNPR(bill.subtotalPaisa), right, y, { align: 'right' });
    y += 4;
    if (bill.discountPaisa > 0) {
      doc.text('Discount', left, y);
      doc.text(`-${formatNPR(bill.discountPaisa)}`, right, y, { align: 'right' });
      y += 4;
    }
    if (bill.servicePaisa > 0) {
      doc.text('Service', left, y);
      doc.text(formatNPR(bill.servicePaisa), right, y, { align: 'right' });
      y += 4;
    }
    if (bill.vatPaisa > 0) {
      doc.text('VAT', left, y);
      doc.text(formatNPR(bill.vatPaisa), right, y, { align: 'right' });
      y += 4;
    }
    doc.setFont('helvetica', 'bold');
    doc.text('Grand Total', left, y);
    doc.text(formatNPR(bill.grandTotalPaisa), right, y, { align: 'right' });
    y += 5;
    doc.setFont('helvetica', 'normal');
    if (credit && credit.status === 'outstanding') {
      if ((credit.paidUpfrontPaisa || 0) > 0) {
        doc.text(`Paid now${payment ? ` (${labelPaymentMethod(payment.method, 'en')})` : ''}`, left, y);
        doc.text(formatNPR(credit.paidUpfrontPaisa || 0), right, y, { align: 'right' });
        y += 4;
      }
      doc.setFont('helvetica', 'bold');
      doc.text('Udharo balance due', left, y);
      doc.text(formatNPR(credit.amountPaisa), right, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 6;
    } else if (payment) {
      doc.text(`Method: ${labelPaymentMethod(payment.method, 'en')}${payment.isSimulated ? ' (Simulated)' : ''}`, left, y);
      y += 4;
      doc.text('Received', left, y);
      doc.text(formatNPR(payment.amountReceivedPaisa), right, y, { align: 'right' });
      y += 4;
      doc.text('Change', left, y);
      doc.text(formatNPR(payment.changePaisa), right, y, { align: 'right' });
      y += 6;
    }
    doc.setFontSize(paper === 'a4' ? 8.5 : 7);
    doc.text(shop.receiptFooter, widthMm / 2, y, { align: 'center', maxWidth: widthMm - left * 2 });
    doc.save(`${payment?.receiptNumber || credit?.creditNumber || bill.billNumber}.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl rounded-2xl border border-stone-200 bg-white shadow-2xl overflow-hidden">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3.5 bg-[#F8F5EE]">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[#202824]">
              {isDraft ? 'Unpaid Draft Bill' : payment ? `Receipt ${payment.receiptNumber}` : `Credit Bill ${bill.billNumber}`}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-stone-200/70 p-0.5 text-xs font-medium">
              {(['80mm', '58mm', 'a4'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaper(sz)}
                  className={`rounded-md px-2.5 py-1 uppercase transition-colors ${
                    paper === sz ? 'bg-white text-[#174A3A] shadow-sm' : 'text-stone-600'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={downloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-[#202824] hover:bg-stone-50"
            >
              <Download className="h-3.5 w-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#174A3A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#10382C]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button type="button" onClick={onClose} aria-label="Close receipt" className="p-1.5 text-stone-500 hover:text-stone-800">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[75vh] overflow-y-auto bg-stone-100 p-6 flex justify-center">
          <div
            className={`bg-white text-[#202824] border border-stone-200 shadow-sm p-5 ${
              paper === '58mm' ? 'print-thermal-58 text-[11px]' : paper === '80mm' ? 'print-thermal-80 text-xs' : 'w-full max-w-xl text-sm p-8'
            }`}
          >
            <div className="text-center border-b border-dashed border-stone-300 pb-3">
              <p className="text-base font-bold tracking-tight">{shop.shopName}</p>
              <p className="text-stone-600 mt-0.5">{shop.address}</p>
              <p className="text-stone-600">{shop.phone}</p>
              <p className="mt-2 font-semibold uppercase tracking-wide">
                {isDraft
                  ? 'Unpaid Draft'
                  : credit && credit.status === 'outstanding'
                  ? (credit.paidUpfrontPaisa || 0) > 0
                    ? 'Partial Payment · Udharo'
                    : 'Customer Credit · Udharo'
                  : payment?.isSimulated
                  ? 'Simulated Receipt'
                  : 'Tax Receipt'}
              </p>
            </div>

            <div className="py-3 border-b border-dashed border-stone-300 space-y-1 font-mono tabular-nums">
              <div className="flex justify-between">
                <span>Bill</span>
                <span>{bill.billNumber}</span>
              </div>
              {payment && (
                <div className="flex justify-between">
                  <span>Receipt</span>
                  <span>{payment.receiptNumber}</span>
                </div>
              )}
              {credit && (
                <>
                  <div className="flex justify-between">
                    <span>Credit ID</span>
                    <span>{credit.creditNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Customer</span>
                    <span>{credit.customerRef}</span>
                  </div>
                  {credit.customerPhone && (
                    <div className="flex justify-between">
                      <span>Phone</span>
                      <span>{credit.customerPhone}</span>
                    </div>
                  )}
                  {credit.dueDate && (
                    <div className="flex justify-between">
                      <span>Due Date</span>
                      <span>{credit.dueDate}</span>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-between">
                <span>Table</span>
                <span>{bill.tableName}</span>
              </div>
              <div className="flex justify-between">
                <span>Date (NPT)</span>
                <span>{formatKathmanduDateTime(bill.createdAt, 'en')}</span>
              </div>
              <div className="flex justify-between">
                <span>Cashier</span>
                <span>{bill.issuedByName}</span>
              </div>
            </div>

            <div className="py-3 border-b border-dashed border-stone-300 space-y-2">
              {bill.items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {item.quantity} × {language === 'ne' ? item.productNameNe : item.productName}
                    </p>
                    {item.optionsLabel && <p className="text-[11px] text-stone-500">{item.optionsLabel}</p>}
                  </div>
                  <span className="font-mono tabular-nums shrink-0">{formatNPR(item.lineTotalPaisa)}</span>
                </div>
              ))}
            </div>

            <div className="py-3 space-y-1 font-mono tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatNPR(bill.subtotalPaisa)}</span>
              </div>
              {bill.discountPaisa > 0 && (
                <div className="flex justify-between text-emerald-800">
                  <span>
                    Discount {bill.discountType === 'percent' ? `(${bill.discountValue / 100}%)` : ''}
                  </span>
                  <span>-{formatNPR(bill.discountPaisa)}</span>
                </div>
              )}
              {bill.servicePaisa > 0 && (
                <div className="flex justify-between">
                  <span>Service ({bill.serviceRateBps / 100}%)</span>
                  <span>{formatNPR(bill.servicePaisa)}</span>
                </div>
              )}
              {bill.vatPaisa > 0 && (
                <div className="flex justify-between">
                  <span>VAT ({bill.vatRateBps / 100}%)</span>
                  <span>{formatNPR(bill.vatPaisa)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-stone-300 pt-2 text-sm font-bold">
                <span>Grand Total</span>
                <span>{formatNPR(bill.grandTotalPaisa)}</span>
              </div>
              {credit && credit.status === 'outstanding' ? (
                <div className="pt-2 space-y-1 border-t border-dashed border-stone-300">
                  {(credit.paidUpfrontPaisa || 0) > 0 && (
                    <div className="flex justify-between text-emerald-800">
                      <span>Paid now{payment ? ` (${labelPaymentMethod(payment.method, language)})` : ''}</span>
                      <span>{formatNPR(credit.paidUpfrontPaisa || 0)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-semibold text-amber-800">
                    <span>Udharo balance due</span>
                    <span>{formatNPR(credit.amountPaisa)}</span>
                  </div>
                </div>
              ) : (
                <>
                  {credit && (credit.paidUpfrontPaisa || 0) > 0 && (
                    <div className="pt-2 flex justify-between text-stone-600 border-t border-dashed border-stone-300">
                      <span>Paid upfront</span>
                      <span>{formatNPR(credit.paidUpfrontPaisa || 0)}</span>
                    </div>
                  )}
                  {payment && (
                    <div className="pt-2 space-y-1 border-t border-dashed border-stone-300">
                      <div className="flex justify-between">
                        <span>Status</span>
                        <span>Paid{payment.isSimulated ? ' (Simulated)' : ''}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Method</span>
                        <span>{labelPaymentMethod(payment.method, language)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Received</span>
                        <span>{formatNPR(payment.amountReceivedPaisa)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Change</span>
                        <span>{formatNPR(payment.changePaisa)}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <p className="mt-3 pt-3 border-t border-dashed border-stone-300 text-center text-stone-600 leading-relaxed">
              {language === 'ne' ? shop.receiptFooterNe : shop.receiptFooter}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
