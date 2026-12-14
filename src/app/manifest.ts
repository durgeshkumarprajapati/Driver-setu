import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'DriverSetu — Your Car. Your Driver. Your Journey.',
    short_name: 'DriverSetu',
    description:
      'India-first professional driver-booking marketplace. Verified chauffeurs for your own vehicle.',
    start_url: '/en',
    display: 'standalone',
    background_color: '#F7F5F0',
    theme_color: '#102746',
    icons: [
      {
        src: '/icons/driversetu_pwa_icon_svg.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
      {
        src: '/icons/driversetu_app_icon_square.jpeg',
        sizes: '512x512',
        type: 'image/jpeg',
      },
    ],
  };
}
