import '@bklit/ui/styles.css';
import './globals.css';
import '../../../packages/ui/src/ui.css';
import '../../../packages/renderer/src/renderer.css';
import type {ReactNode} from 'react';
import {APPEARANCE_BOOT} from '../lib/appearance';
export const metadata={title:'Tectonic — an ERP that builds itself around your business',description:'Describe your business in English, Urdu or Roman Urdu. Tectonic composes a correct, safe ERP from tested modules.'};
export default function RootLayout({children}:{children:ReactNode}){
  return <html lang="en" data-theme="dark" suppressHydrationWarning><body>
  <script dangerouslySetInnerHTML={{__html:`try{var t=localStorage.getItem('tectonic-theme');if(t)document.documentElement.dataset.theme=t;var l=localStorage.getItem('tectonic-locale');if(l==='ur'){document.documentElement.lang='ur';document.documentElement.dir='rtl'}}catch(e){}`}}/>
  <script dangerouslySetInnerHTML={{__html:APPEARANCE_BOOT}}/>
  {children}</body></html>;
}
