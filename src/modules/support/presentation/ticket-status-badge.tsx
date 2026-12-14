import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type {
  SupportTicketPriorityValue,
  SupportTicketStatusValue,
} from '@/modules/support/domain/support-rules';

const STATUS_VARIANT: Record<SupportTicketStatusValue, 'default' | 'gold' | 'success' | 'outline'> =
  {
    OPEN: 'gold',
    IN_PROGRESS: 'default',
    WAITING_FOR_USER: 'gold',
    RESOLVED: 'success',
    CLOSED: 'outline',
  };

export function TicketStatusBadge({ status }: { status: SupportTicketStatusValue }) {
  const t = useTranslations('supportDesk');
  return <Badge variant={STATUS_VARIANT[status]}>{t(`status_${status}`)}</Badge>;
}

export function TicketPriorityBadge({ priority }: { priority: SupportTicketPriorityValue }) {
  const t = useTranslations('supportDesk');
  return (
    <Badge variant={priority === 'URGENT' || priority === 'HIGH' ? 'destructive' : 'outline'}>
      {t(`priority_${priority}`)}
    </Badge>
  );
}
