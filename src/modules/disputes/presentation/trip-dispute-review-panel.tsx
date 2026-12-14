'use client';

import { useState } from 'react';
import { MessageSquareWarning, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface TripDisputeReviewPanelProps {
  tripId: string;
  isCompleted: boolean;
  canReview: boolean;
}

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function TripDisputeReviewPanel({
  tripId,
  isCompleted,
  canReview,
}: TripDisputeReviewPanelProps) {
  const t = useTranslations('disputes');

  const [category, setCategory] = useState('SERVICE_QUALITY');
  const [description, setDescription] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);
  const [disputeMsg, setDisputeMsg] = useState<string | null>(null);
  const [disputeErr, setDisputeErr] = useState<string | null>(null);

  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);
  const [reviewErr, setReviewErr] = useState<string | null>(null);

  async function submitDispute(e: React.FormEvent) {
    e.preventDefault();
    setDisputeBusy(true);
    setDisputeMsg(null);
    setDisputeErr(null);
    try {
      const res = await fetch('/api/disputes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId, category, description }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setDisputeErr(json?.error?.message ?? t('disputeError'));
        return;
      }
      setDescription('');
      setDisputeMsg(t('disputeSubmitted'));
    } finally {
      setDisputeBusy(false);
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    setReviewBusy(true);
    setReviewMsg(null);
    setReviewErr(null);
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId,
          rating: Number(rating),
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setReviewErr(json?.error?.message ?? t('reviewError'));
        return;
      }
      setReviewMsg(t('reviewSubmitted'));
    } finally {
      setReviewBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquareWarning className="h-4 w-4 text-primary" />
            <span>{t('raiseDisputeTitle')}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitDispute} className="space-y-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="SERVICE_QUALITY">{t('catSERVICE_QUALITY')}</option>
              <option value="BILLING_ISSUE">{t('catBILLING_ISSUE')}</option>
              <option value="SAFETY_CONCERN">{t('catSAFETY_CONCERN')}</option>
              <option value="DRIVER_BEHAVIOR">{t('catDRIVER_BEHAVIOR')}</option>
              <option value="CUSTOMER_BEHAVIOR">{t('catCUSTOMER_BEHAVIOR')}</option>
              <option value="OTHER">{t('catOTHER')}</option>
            </select>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              required
              minLength={10}
              maxLength={1000}
            />
            {disputeErr ? <p className="text-xs text-destructive">{disputeErr}</p> : null}
            {disputeMsg ? <p className="text-xs text-emerald-700">{disputeMsg}</p> : null}
            <Button type="submit" size="sm" variant="outline" disabled={disputeBusy}>
              {t('submitDispute')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {canReview && isCompleted ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Star className="h-4 w-4 text-primary" />
              <span>{t('rateTripTitle')}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitReview} className="space-y-3">
              <select
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="5">5 ★</option>
                <option value="4">4 ★</option>
                <option value="3">3 ★</option>
                <option value="2">2 ★</option>
                <option value="1">1 ★</option>
              </select>
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('commentLabel')}
                maxLength={500}
              />
              {reviewErr ? <p className="text-xs text-destructive">{reviewErr}</p> : null}
              {reviewMsg ? <p className="text-xs text-emerald-700">{reviewMsg}</p> : null}
              <Button type="submit" size="sm" disabled={reviewBusy}>
                {t('submitReview')}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
