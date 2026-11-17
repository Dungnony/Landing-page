const LABELS: Record<string, string> = {
  local: 'LOCAL: môi trường phát triển, dữ liệu có thể là dữ liệu thử',
  test: 'TEST: dữ liệu thử',
  staging: 'STAGING: dữ liệu thử, không dùng để mua hàng',
};

/** Nhãn môi trường. Không hiển thị ở production. */
export function EnvBanner({ appEnv }: { appEnv: string }) {
  const label = LABELS[appEnv];
  if (!label) return null;
  return (
    <div role="status" data-env-banner className="bg-amber-300 px-4 py-1 text-center text-sm font-medium text-amber-950">
      {label}
    </div>
  );
}
