import BountyGameRoot from '../../../games/bounty-tablet/components/BountyGameRoot';

export const metadata = {
  title: 'MERC-OS // Field Deck — Guilda de Caçadores',
  description: 'Terminal tático multiplayer e solo de caçadores de recompensas.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#060706',
};

export default function BountyTabletPage() {
  return (
    <main className="min-h-[100dvh] lg:h-[100dvh] w-full bg-[#060706] p-0 sm:p-1.5 lg:p-2 flex flex-col overflow-x-clip">
      <BountyGameRoot />
    </main>
  );
}
