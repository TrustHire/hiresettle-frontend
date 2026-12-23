import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, type Locale } from '@/lib/i18n';
import type { Engagement, Milestone } from '@/types';
import type { MilestoneAction } from './useMilestoneAction';
import { CompanyActions } from './CompanyActions';

const confirmMilestone = vi.fn().mockResolvedValue('tx-confirm');
const raiseDispute = vi.fn().mockResolvedValue('tx-dispute');
const submitDisputeReason = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/stellar/contract', () => ({
  confirmMilestone: (...args: unknown[]) => confirmMilestone(...args),
  raiseDispute: (...args: unknown[]) => raiseDispute(...args),
}));

vi.mock('@/lib/api/services', () => ({
  milestonesApi: {
    submitDisputeReason: (...args: unknown[]) => submitDisputeReason(...args),
  },
}));

const ADDRESS = 'GCOMPANYADDRESS';

const milestone = {
  id: 'm-1',
  milestoneIndex: 0,
  name: 'Candidate placed',
  kind: 'Placement',
  status: 'ProofSubmitted',
  paymentPercent: 50,
} as Milestone;

const engagement = { id: 'ENG-1', status: 'Active', milestones: [milestone] } as unknown as Engagement;

function makeAction(overrides: Partial<MilestoneAction> = {}): MilestoneAction {
  return {
    address: ADDRESS,
    loading: false,
    onStatus: vi.fn(),
    // Run the contract call straight away, like the real hook does.
    run: vi.fn(async (fn: () => Promise<unknown>) => {
      await fn();
    }),
    modalProps: {} as MilestoneAction['modalProps'],
    ...overrides,
  };
}

function renderActions(
  action: MilestoneAction,
  { status = milestone.status, isActive = true, locale = 'en' as Locale } = {},
) {
  return render(
    <I18nProvider initialLocale={locale}>
      <CompanyActions
        engagement={engagement}
        milestone={{ ...milestone, status }}
        isActive={isActive}
        action={action}
      />
    </I18nProvider>,
  );
}

describe('CompanyActions', () => {
  beforeEach(() => {
    confirmMilestone.mockClear();
    raiseDispute.mockClear();
    submitDisputeReason.mockClear();
  });

  it('confirms the milestone through the shared action runner', async () => {
    const action = makeAction();
    renderActions(action);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & release' }));

    expect(action.run).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(confirmMilestone).toHaveBeenCalledWith(
        { callerAddress: ADDRESS, engagementId: 'ENG-1', milestoneIndex: 0 },
        action.onStatus,
      ),
    );
  });

  it('requires a 20-character reason before raising a dispute', async () => {
    const action = makeAction();
    renderActions(action);

    fireEvent.click(screen.getByRole('button', { name: 'Dispute' }));
    const submit = screen.getByRole('button', { name: 'Raise dispute' });
    const textarea = screen.getByPlaceholderText('Describe the issue with the submitted proof…');

    fireEvent.change(textarea, { target: { value: 'Too short' } });
    expect(submit).toBeDisabled();

    const reason = 'The proof does not show a signed offer letter.';
    fireEvent.change(textarea, { target: { value: `  ${reason}  ` } });
    expect(submit).toBeEnabled();

    fireEvent.click(submit);

    await vi.waitFor(() => expect(submitDisputeReason).toHaveBeenCalledWith('ENG-1', 0, reason));
    expect(raiseDispute).toHaveBeenCalledWith(
      { callerAddress: ADDRESS, engagementId: 'ENG-1', milestoneIndex: 0 },
      action.onStatus,
    );
    expect(screen.queryByRole('button', { name: 'Raise dispute' })).not.toBeInTheDocument();
  });

  it('hides the actions while a transaction is in flight', () => {
    renderActions(makeAction({ loading: true }));

    expect(screen.queryByRole('button', { name: 'Confirm & release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dispute' })).not.toBeInTheDocument();
  });

  it('renders nothing when the milestone has no proof to review', () => {
    renderActions(makeAction(), { status: 'Pending' });

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is translated when French is selected', () => {
    renderActions(makeAction(), { locale: 'fr' });

    expect(screen.getByRole('button', { name: 'Confirmer et verser' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Contester' })).toBeInTheDocument();
  });
});
