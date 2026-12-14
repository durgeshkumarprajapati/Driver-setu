import { NextResponse } from 'next/server';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Retired. Trips no longer use per-trip codes: the customer has a fixed trip PIN (shown on their trip
 * page) that the driver enters to start the trip, and the driver completes the trip without any code.
 */
export function POST() {
  return NextResponse.json(
    {
      error: {
        code: 'GONE',
        message:
          'This endpoint was retired. Use the customer trip PIN to start a trip; completing a trip needs no code.',
      },
    },
    { status: 410, headers: NO_STORE }
  );
}
