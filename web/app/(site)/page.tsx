import { AnnouncementBar } from "@/components/site/announcement-bar";
import { FaqBlock } from "@/components/site/blocks/faq-block";
import { IntegrationTiles } from "@/components/site/blocks/integration-tiles";
import { SafeForSchools } from "@/components/site/blocks/safe-for-schools";
import { HomeBento } from "@/components/home/bento";
import { DetectionStory } from "@/components/home/detection-story";
import { HOME_FAQ } from "@/components/home/faq-items";
import { HomeHero } from "@/components/home/hero";
import { LogoStrip } from "@/components/home/logo-strip";
import { ProSuite } from "@/components/home/pro-suite";
import { UseCaseMarquee } from "@/components/home/use-case-marquee";

export default function HomePage() {
  return (
    <>
      <AnnouncementBar />
      <HomeHero />
      <LogoStrip />
      <HomeBento />
      <DetectionStory />
      <IntegrationTiles />
      <UseCaseMarquee />
      <ProSuite />
      <SafeForSchools />
      <FaqBlock items={HOME_FAQ} lead="Everything you need to know about GPTHero and how it detects AI writing." />
    </>
  );
}
