import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OnboardingChecklist } from './OnboardingChecklist';
import type { AccountSetup } from '@/lib/hooks/use-account-setup';

// Mock the sub-components used in steps
vi.mock('./TestnetHelpers', () => ({
  FriendbotButton: () => <button data-testid="friendbot-button">Get Test XLM</button>,
  UsdcTrustlineButton: () => <button data-testid="trustline-button">Add USDC</button>,
}));

// Mock the cn utility
vi.mock('@/lib/utils', () => ({
  cn: (...args: (string | undefined | null | false)[]) => args.filter(Boolean).join(' '),
}));

const makeSetup = (overrides: Partial<AccountSetup> = {}): AccountSetup => ({
  freighterInstalled: false,
  networkOk: false,
  funded: false,
  hasUsdcTrustline: false,
  isTestnet: true,
  accountError: null,
  refetch: vi.fn(),
  ...overrides,
});

describe('OnboardingChecklist', () => {
  const defaultProps = {
    setup: makeSetup(),
    onDismiss: vi.fn(),
  };

  it('renders all four onboarding steps', () => {
    render(<OnboardingChecklist {...defaultProps} />);
    
    expect(screen.getByText('Install Freighter')).toBeInTheDocument();
    expect(screen.getByText('Switch Freighter to Testnet')).toBeInTheDocument();
    expect(screen.getByText('Fund your account')).toBeInTheDocument();
    expect(screen.getByText('Add a USDC trustline')).toBeInTheDocument();
  });

  it('shows correct progress count', () => {
    render(<OnboardingChecklist {...defaultProps} />);
    expect(screen.getByText('0 of 4 steps complete')).toBeInTheDocument();
  });

  it('updates progress when steps are complete', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({
          freighterInstalled: true,
          networkOk: true,
        })}
      />
    );
    expect(screen.getByText('2 of 4 steps complete')).toBeInTheDocument();
  });

  it('shows "You\'re all set" when all steps complete', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({
          freighterInstalled: true,
          networkOk: true,
          funded: true,
          hasUsdcTrustline: true,
        })}
      />
    );
    expect(screen.getByText("You're all set")).toBeInTheDocument();
  });

  it('shows action buttons for incomplete steps', () => {
    render(<OnboardingChecklist {...defaultProps} />);
    
    expect(screen.getByTestId('friendbot-button')).toBeInTheDocument();
    expect(screen.getByTestId('trustline-button')).toBeInTheDocument();
  });

  it('does not show action buttons for completed steps', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({
          freighterInstalled: true,
          networkOk: true,
          funded: true,
          hasUsdcTrustline: true,
        })}
      />
    );
    
    expect(screen.queryByTestId('friendbot-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trustline-button')).not.toBeInTheDocument();
  });

  it('shows Mainnet label when not testnet', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({ isTestnet: false })}
      />
    );
    expect(screen.getByText('Switch Freighter to Mainnet')).toBeInTheDocument();
  });

  it('calls onDismiss when dismiss button clicked', async () => {
    const onDismiss = vi.fn();
    render(<OnboardingChecklist {...defaultProps} onDismiss={onDismiss} />);
    
    await screen.getByTitle('Dismiss').click();
    expect(onDismiss).toHaveBeenCalled();
  });

  it('calls refetch when refresh button clicked', async () => {
    const refetch = vi.fn();
    render(<OnboardingChecklist {...defaultProps} setup={makeSetup({ refetch })} />);
    
    await screen.getByTitle('Re-check').click();
    expect(refetch).toHaveBeenCalled();
  });

  it('shows error message when accountError is present', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({ accountError: 'Could not reach Horizon' })}
      />
    );
    expect(screen.getByText(/Couldn't check your account on Horizon\./)).toBeInTheDocument();
  });

  it('shows loading state for pending steps', () => {
    render(
      <OnboardingChecklist
        {...defaultProps}
        setup={makeSetup({
          freighterInstalled: null as unknown as boolean,
          networkOk: null as unknown as boolean,
        })}
      />
    );
    // null values should show loading spinners
    expect(screen.getAllByLabelText('Checking')).toHaveLength(2);
  });
});