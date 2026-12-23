"use client";

import type { Engagement } from '@/types';
import { MilestoneRow } from './MilestoneRow';

export { CalendarMenu } from './CalendarMenu';

interface Props {
  engagement: Engagement;
  userRole: string;
  onUpdate: () => void;
}

export function MilestoneTimeline({ engagement, userRole, onUpdate }: Props) {
  return (
    <div className="card divide-y divide-gray-50">
      {engagement.milestones.map((milestone) => (
        <MilestoneRow
          key={milestone.id}
          milestone={milestone}
          engagement={engagement}
          userRole={userRole}
          onUpdate={onUpdate}
        />
      ))}
    </div>
  );
}
