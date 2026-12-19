'use client';

import React, { useEffect, useState, useRef } from 'react';
import { Printer, Check, Copy } from 'lucide-react';
import {
  ThermalTagType,
  TagInputItem,
  calculateTagLayout,
  formatTagData,
  generateThermalPrintCss,
} from '../../lib/barcode/thermalTags';
import { generateCode128Svg, generateQrSvg } from '../../lib/barcode/code128';
import { BarcodeLabelConfig } from '../../modules/settings/types';
import { encodeSecretCostCipher } from '../../modules/settings/customization';
import { useShowroomOptional } from '../../context/ShowroomContext';

export interface ThermalBarcodeTagProps {
  item: TagInputItem;
  initialTagType?: ThermalTagType;
  shopName?: string;
  barcodeConfig?: BarcodeLabelConfig;
  showControls?: boolean;
  className?: string;
  onPrinted?: () => void;
}

export const ThermalBarcodeTag: React.FC<ThermalBarcodeTagProps> = ({
  item,
  initialTagType,
  shopName = 'JEWELBILL SHOWROOM',
  barcodeConfig: propConfig,
  showControls = true,
  className = '',
  onPrinted,
}) => {
  const ctx = useShowroomOptional();
  const cfg = propConfig ?? ctx?.showroomSettings?.barcodeConfig;
  const resolvedDefaultType: ThermalTagType =
    initialTagType ?? cfg?.tagShapePreset ?? 'butterfly_50x25';

  const [tagType, setTagType] = useState<ThermalTagType>(resolvedDefaultType);
  const [barcodeSvg, setBarcodeSvg] = useState<string>('');
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const printContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialTagType && cfg?.tagShapePreset) {
      setTagType(cfg.tagShapePreset);
    }
  }, [initialTagType, cfg?.tagShapePreset]);

  const formatted = formatTagData(item, shopName);
  const layout = calculateTagLayout(tagType);
  const isButterfly = layout.canonicalType === 'butterfly_50x25';
  const isBox = layout.canonicalType === 'box_60x40';
  const tagLayoutMode = cfg?.tagLayoutMode ?? 'barcode_standard';
  const showQr = tagLayoutMode === 'qr_smart';

  const showGross = cfg?.showGrossWeight ?? true;
  const showNet = cfg?.showNetWeight ?? true;
  const showPurity = cfg?.showPurity ?? true;
  const showHuid = cfg?.showHuid ?? true;
  const showPrice = cfg?.showPriceEstimate ?? false;
  const showSecret = cfg?.showSecretCostCode ?? false;
  const cipher = cfg?.secretCostCipher || 'GOLDMARKET';

  const makingNum =
    typeof item.makingCharges === 'object'
      ? Number(item.makingCharges?.value || 0)
      : Number(item.defaultMakingValue || 0);
  const secretCodeText =
    showSecret && makingNum > 0
      ? encodeSecretCostCipher(makingNum, cipher)
      : showSecret
        ? encodeSecretCostCipher(Math.round((item.grossWeight ?? 0) * 100), cipher)
        : '';

  useEffect(() => {
    let active = true;
    const codeText = formatted.barcode || formatted.productCode || 'JW-00000000';

    if (showQr) {
      generateQrSvg(codeText, 2)
        .then((svg) => {
          if (active) {
            setQrSvg(svg.replace(/<\?xml.*?\?>/gi, '').replace(/<!DOCTYPE.*?>/gi, ''));
          }
        })
        .catch(() => {
          if (active) setQrSvg('');
        });
    } else {
      generateCode128Svg(codeText, {
        scale: 2,
        height: isBox ? 11 : isButterfly ? 10 : 8,
        includeText: false,
      })
        .then((svg) => {
          if (active) {
            setBarcodeSvg(
              svg.replace(/<\?xml.*?\?>/gi, '').replace(/<!DOCTYPE.*?>/gi, '')
            );
          }
        })
        .catch(() => {
          if (active) setBarcodeSvg('');
        });
    }

    return () => {
      active = false;
    };
  }, [formatted.barcode, formatted.productCode, isButterfly, isBox, showQr]);

  const handlePrint = () => {
    window.print();
    if (onPrinted) onPrinted();
  };

  const handleCopyCode = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(formatted.barcode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div className={`flex flex-col items-center gap-4 ${className}`}>
      <style
        dangerouslySetInnerHTML={{
          __html: generateThermalPrintCss(tagType),
        }}
      />

      {showControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 w-full max-w-lg px-3 py-2 bg-[var(--surface-secondary)] border border-[var(--border-subtle)] rounded-xl text-xs">
          <div className="flex items-center gap-1 bg-[var(--surface-primary)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
            {[
              { id: 'butterfly_50x25' as const, label: '50×25 Butterfly' },
              { id: 'dumbbell_38x25' as const, label: '38×25 Dumbbell' },
              { id: 'box_60x40' as const, label: '60×40 Box' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTagType(opt.id)}
                className={`px-2 py-1 rounded-md font-medium transition-all ${
                  layout.canonicalType === opt.id
                    ? 'bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCode}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-tertiary)] transition-colors"
              title="Copy Barcode Value"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1 bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-bold rounded-lg shadow transition-all flex items-center gap-1.5"
            >
              <Printer size={13} /> Print Tag
            </button>
          </div>
        </div>
      )}

      <div className="p-3 bg-black/20 rounded-2xl border border-[var(--border-subtle)] flex justify-center">
        <div
          ref={printContainerRef}
          id="thermal-tag-printable"
          className="thermal-tag-printable bg-white text-black select-none font-sans overflow-hidden shadow-2xl border border-gray-300"
          style={{
            width: `${layout.dimensionsMm.width}mm`,
            height: `${layout.dimensionsMm.height}mm`,
            boxSizing: 'border-box',
          }}
        >
          <div className="w-full h-full flex justify-between items-stretch p-[1mm] leading-none">
            {/* Left Wing */}
            <div
              className="flex flex-col justify-between overflow-hidden text-left"
              style={{ width: `${layout.dimensionsMm.leftWingWidth - 1.5}mm` }}
            >
              <div>
                <div className="text-[7px] font-black uppercase tracking-tight text-gray-900 truncate">
                  {formatted.shopName}
                </div>
                <div className="text-[7.5px] font-mono font-bold tracking-tight text-black truncate">
                  {formatted.productCode}
                </div>
              </div>

              <div className="w-full my-0.5 flex items-center justify-start overflow-hidden">
                {showQr ? (
                  qrSvg ? (
                    <div
                      className="w-[10mm] h-[10mm] [&>svg]:w-full [&>svg]:h-full"
                      dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                  ) : (
                    <div className="w-[9mm] h-[9mm] bg-gray-200 animate-pulse rounded" />
                  )
                ) : barcodeSvg ? (
                  <div
                    className="w-full max-h-[8mm] [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[8mm]"
                    dangerouslySetInnerHTML={{ __html: barcodeSvg }}
                  />
                ) : (
                  <div className="h-[7mm] w-full bg-gray-200 animate-pulse rounded" />
                )}
              </div>

              <div className="flex items-center justify-between text-[6.5px] font-bold text-gray-800">
                {showPurity ? (
                  <span className="bg-black text-white px-0.5 rounded-xs font-mono">
                    {formatted.purityBadge}
                  </span>
                ) : (
                  <span />
                )}
                <span className="font-mono text-gray-600">{formatted.hsnFormatted}</span>
              </div>
            </div>

            {/* Bridge Loop */}
            <div
              className="flex flex-col items-center justify-center border-l border-r border-dashed border-gray-300"
              style={{ width: `${layout.dimensionsMm.bridgeWidth}mm` }}
            >
              <div className="w-[1.2mm] h-[16mm] rounded-full bg-gray-200 border border-gray-400 opacity-60" />
            </div>

            {/* Right Wing */}
            <div
              className="flex flex-col justify-between text-right pl-1 overflow-hidden"
              style={{ width: `${layout.dimensionsMm.rightWingWidth - 1.5}mm` }}
            >
              {showGross && (
                <div className="text-[7px] font-mono leading-tight">
                  <span className="text-gray-600">GW:</span>{' '}
                  <span className="font-bold text-black">
                    {formatted.grossWeightFormatted.replace('GW: ', '')}
                  </span>
                </div>
              )}

              {formatted.stoneWeightFormatted && tagLayoutMode !== 'minimal_showroom' && (
                <div className="text-[6.5px] font-mono leading-tight">
                  <span className="text-gray-500">SW:</span>{' '}
                  <span className="text-black">
                    {formatted.stoneWeightFormatted.replace('SW: ', '')}
                  </span>
                </div>
              )}

              {showNet && (
                <div className="text-[7.5px] font-mono font-black text-black leading-tight border-y border-gray-300 py-0.5">
                  <span className="text-gray-800 text-[6px]">NW:</span>
                  {formatted.netWeightFormatted.replace('NW: ', '')}
                </div>
              )}

              {tagLayoutMode !== 'minimal_showroom' && (
                <div className="text-[6.5px] font-mono font-semibold text-gray-900 leading-tight truncate">
                  {formatted.makingFormatted}
                </div>
              )}

              {showHuid && (
                <div className="text-[6.5px] font-mono font-bold text-black leading-tight truncate">
                  {formatted.huidFormatted}
                </div>
              )}

              {showSecret && secretCodeText && (
                <div className="text-[6.5px] font-mono font-bold text-gray-800 leading-tight truncate">
                  CD:{secretCodeText}
                </div>
              )}

              {showPrice && formatted.makingFormatted && (
                <div className="text-[6.5px] font-mono font-bold text-black leading-tight truncate">
                  {formatted.makingFormatted}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="text-center text-[11px] text-[var(--text-secondary)]">
        <span>
          Format: <strong className="text-[var(--accent-gold-text)] font-mono">{layout.name}</strong>
        </span>
        <span className="mx-2">·</span>
        <span>{showQr ? 'QR Smart Tag' : tagLayoutMode === 'minimal_showroom' ? 'Minimal Showroom' : 'Code-128'}</span>
        <span className="mx-2">·</span>
        <span>203/300 DPI</span>
      </div>
    </div>
  );
};
