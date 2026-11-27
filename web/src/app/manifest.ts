import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Pantheon — Private Reading Room',
    short_name: 'Pantheon',
    description:
      'Converse by text or on-device voice with history’s sharpest minds, grounded strictly in each person’s dedicated local library.',
    start_url: '/',
    display: 'standalone',
    background_color: '#12161F',
    theme_color: '#12161F',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
