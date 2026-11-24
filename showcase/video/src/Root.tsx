import React from 'react';
import { AbsoluteFill, Composition } from 'remotion';
import { Main, TOTAL } from './Main';
import { Metric, METRIC_DURATION } from './scenes/Metric';
import { Open, OPEN_DURATION } from './scenes/Open';
import { TitleCard } from './scenes/Text';
import { FontFaces } from './theme';

const withFonts = (C: React.FC) => () => (
  <AbsoluteFill>
    <FontFaces />
    <C />
  </AbsoluteFill>
);

const Title = () => <TitleCard title="Not in the docs?" sub="It says so, and takes a message." duration={60} />;

export const Root: React.FC = () => (
  <>
    <Composition id="Showcase" component={Main} durationInFrames={TOTAL} fps={30} width={1920} height={1080} defaultProps={{ bgm: true }} />
    <Composition id="TestOpen" component={withFonts(Open)} durationInFrames={OPEN_DURATION} fps={30} width={1920} height={1080} />
    <Composition id="TestMetric" component={withFonts(Metric)} durationInFrames={METRIC_DURATION} fps={30} width={1920} height={1080} />
    <Composition id="TestTitle" component={withFonts(Title)} durationInFrames={60} fps={30} width={1920} height={1080} />
  </>
);
