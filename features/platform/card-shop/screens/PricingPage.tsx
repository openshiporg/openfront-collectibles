import { observedDay } from '@/features/storefront/components/cards';
import { getMarketStatus, getPricingRules } from '../actions';
import { RefreshMarketPrices, Repricing } from '../components/PricingActions';
import { PricingRules } from '../components/RuleEditor';
import { DeskError, DeskFrame, DeskLink, DeskSection } from '../components/frame';


export async function PricingPage() {
  const [rules, status] = await Promise.all([getPricingRules(), getMarketStatus()]);
  const latest = status.success ? status.data.latest[0] : null;

  return (
    <DeskFrame
      title="Market & repricing"
      meta={latest ? `${status.success ? status.data.marketPricesCount : 0} market readings · latest ${observedDay(latest.observedAt)}` : 'No market readings yet'}
      actions={<><DeskLink href="/dashboard/market-prices">All readings</DeskLink></>}
    >
      <DeskSection title="Market prices">
        <RefreshMarketPrices />
      </DeskSection>

      <DeskSection title="Pricing rules" meta={rules.success ? `${rules.data.pricingRules.length} rules` : undefined}>
        {!rules.success ? <DeskError message={rules.error} /> : <PricingRules rules={rules.data.pricingRules} />}
      </DeskSection>

      <DeskSection title="Repricing">
        <p className="text-sm text-muted-foreground">
          Applies the rules to every variant set to follow the market, from its latest reading. Swings past a rule&rsquo;s review limit are listed, not applied.
        </p>
        <Repricing />
      </DeskSection>
    </DeskFrame>
  );
}

export default PricingPage;
