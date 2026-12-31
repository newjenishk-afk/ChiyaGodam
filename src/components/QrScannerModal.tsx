import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import jsQR from 'jsqr';
import { Camera, Upload, X, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { extractTableTokenFromQr } from '../lib/qrScanner';
import { t } from '../lib/i18n';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const { language, toast } = useApp();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const handleDecodedText = (raw: string) => {
    if (handledRef.current) return;
    const token = extractTableTokenFromQr(raw);
    if (!token) {
      setScanHint(
        t(
          language,
          'That QR code is not a Chiya Godam table card. Please scan the QR on your table.',
          'यो QR कोड चिया गोदामको टेबल कार्ड होइन। कृपया टेबलको QR स्क्यान गर्नुहोस्।'
        )
      );
      return;
    }
    handledRef.current = true;
    stopCamera();
    onClose();
    navigate(`/t/${token}`);
    toast({
      tone: 'success',
      title: t(language, 'Table QR scanned', 'टेबल QR स्क्यान भयो'),
      description: t(language, 'Opening your table menu...', 'तपाईंको टेबल मेनु खुल्दैछ...'),
    });
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      setScanHint(null);
      handledRef.current = false;
      return;
    }

    let cancelled = false;
    handledRef.current = false;
    setCameraError(null);
    setScanHint(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          t(
            language,
            'Camera scanning is not supported on this browser. Please upload a photo of your table QR below.',
            'यो ब्राउजरमा क्यामेरा स्क्यान उपलब्ध छैन। तलबाट QR फोटो अपलोड गर्नुहोस्।'
          )
        );
        return;
      }

      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        scanTimerRef.current = window.setInterval(() => {
          const vid = videoRef.current;
          const canvas = canvasRef.current;
          if (!vid || !canvas || vid.readyState < 2 || handledRef.current) return;
          const width = vid.videoWidth;
          const height = vid.videoHeight;
          if (!width || !height) return;

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(vid, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          const result = jsQR(imageData.data, width, height, { inversionAttempts: 'dontInvert' });
          if (result?.data) {
            handleDecodedText(result.data);
          }
        }, 180);
      } catch {
        if (!cancelled) {
          setCameraError(
            t(
              language,
              'Camera access was blocked. Allow camera permission or upload a photo of the table QR code below.',
              'क्यामेरा अनुमति रोकियो। क्यामेरा अनुमति दिनुहोस् वा तलबाट QR फोटो अपलोड गर्नुहोस्।'
            )
          );
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, language]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanHint(null);

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = canvasRef.current || document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, img.width, img.height);
        const code = jsQR(imageData.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        if (code?.data) {
          handleDecodedText(code.data);
        } else {
          setScanHint(
            t(
              language,
              'No QR code found in that image. Try a clearer, closer photo.',
              'फोटोमा QR कोड भेटिएन। अलि नजिकबाट स्पष्ट फोटो लिनुहोस्।'
            )
          );
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScanHint(t(language, 'Could not read that image.', 'फोटो पढ्न सकिएन।'));
    };
    img.src = objectUrl;
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(language, 'Scan table QR code', 'टेबल QR कोड स्क्यान गर्नुहोस्')}
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#202824]">
              {t(language, 'Scan for Table', 'टेबल QR स्क्यान')}
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              {t(
                language,
                'Point your camera at the QR code card on your table.',
                'आफ्नो टेबलमा रहेको QR कोड कार्डतिर क्यामेरा तेर्स्याउनुहोस्।'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label={t(language, 'Close scanner', 'स्क्यानर बन्द गर्नुहोस्')}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[#10382C]">
          {cameraError ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-[#F8F5EE] space-y-3">
              <AlertTriangle className="h-8 w-8 text-[#D6A65D]" />
              <p className="text-sm leading-relaxed">{cameraError}</p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Viewfinder guides */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-56 w-56 rounded-2xl border-2 border-[#D6A65D]/80 shadow-[0_0_0_999px_rgba(16,56,44,0.38)]" />
              </div>
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#10382C]/70 text-sm font-medium text-[#F8F5EE]">
                  <Camera className="mr-2 h-4 w-4 animate-pulse" />
                  {t(language, 'Starting camera...', 'क्यामेरा खुल्दैछ...')}
                </div>
              )}
            </>
          )}
        </div>

        <canvas ref={canvasRef} className="hidden" />

        {scanHint && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {scanHint}
          </p>
        )}

        <div className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-[#202824] hover:bg-stone-50"
          >
            <Upload className="h-4 w-4" />
            {t(language, 'Upload QR photo', 'QR फोटो अपलोड')}
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[44px] rounded-xl bg-stone-100 px-4 text-sm font-medium text-stone-700 hover:bg-stone-200"
          >
            {t(language, 'Cancel', 'रद्द')}
          </button>
        </div>
      </div>
    </div>
  );
};
