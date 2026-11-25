import React from 'react';
import { AbsoluteFill, Composition } from 'remotion';
import { Main, TOTAL } from './Main';
import { Dashboard, DASHBOARD_DURATION } from './scenes/Dashboard';
import { Metric, METRIC_DURATION } from './scenes/Metric';
import { Open, OPEN_DURATION } from './scenes/Open';
import { Outro, OUTRO_DURATION } from './scenes/Outro';
import { ANSWER_DURATION, AnswerShot, IDK_DURATION, IdkShot } from './scenes/Widget';
import { FontFaces } from './theme';

const withFonts = (C: React.FC) => () => (
  <AbsoluteFill>
    <FontFaces />
    <C />
  </AbsoluteFill>
);

const test = (id: string, C: React.FC, d: number) => (
  <Composition id={id} component={withFonts(C)} durationInFrames={d} fps={30} width={1920} height={1080} />
);

export const Root: React.FC = () => (
  <>
    <Composition id="Showcase" component={Main} durationInFrames={TOTAL} fps={30} width={1920} height={1080} defaultProps={{ bgm: true }} />
    {test('TestOpen', Open, OPEN_DURATION)}
    {test('TestAnswer', AnswerShot, ANSWER_DURATION)}
    {test('TestIdk', IdkShot, IDK_DURATION)}
    {test('TestDashboard', Dashboard, DASHBOARD_DURATION)}
    {test('TestMetric', Metric, METRIC_DURATION)}
    {test('TestOutro', Outro, OUTRO_DURATION)}
  </>
);
