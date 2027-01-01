import {notFound} from 'next/navigation';
import OnboardingClient from '../OnboardingClient';
import {STEPS,type Step} from '../shared';
export default async function Page({params}:{params:Promise<{step:string}>}){
  const {step}=await params;
  if(!STEPS.includes(step as Step))notFound();
  return <OnboardingClient step={step as Step}/>;
}
