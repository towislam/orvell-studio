import { Link, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowUpRight, Facebook, Instagram, Menu, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
const navigation = [{to:'/',label:'Home'},{to:'/services',label:'Services'},{to:'/about',label:'About'},{to:'/portfolio',label:'Portfolio'},{to:'/contact',label:'Contact'}] as const;
export function Wordmark() { return <Link to="/" className="wordmark" aria-label="ORVELL Studio home"><span className="wordmark-main">ORVELL</span><span className="wordmark-sub">S T U D I O</span></Link>; }
export function StudioHeader(){
 const [open,setOpen]=useState(false); const pathname=useRouterState({select:s=>s.location.pathname});
 return <header className="site-header"><Wordmark/><nav aria-label="Main navigation" className="desktop-nav">{navigation.map(item=><Link key={item.to} to={item.to} className="nav-link" aria-current={pathname===item.to?'page':undefined}>{item.label}</Link>)}</nav><Button asChild variant="outline" className="studio-button hidden md:inline-flex"><Link to="/contact">Let’s Work Together <ArrowUpRight/></Link></Button><Button variant="ghost" size="icon" className="mobile-menu-button" aria-label={open?'Close menu':'Open menu'} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</Button>{open&&<nav aria-label="Mobile navigation" className="mobile-nav">{navigation.map(item=><Link key={item.to} to={item.to} className="nav-link" onClick={()=>setOpen(false)} aria-current={pathname===item.to?'page':undefined}>{item.label}</Link>)}</nav>}</header>;
}
export function FinalCTA(){return <section className="final-cta"><p className="eyebrow text-olive">A little more space for what you love</p><h2>Your next gallery deserves<br/>a better finishing process.</h2><Button asChild className="studio-button"><Link to="/contact">Start a Conversation <ArrowUpRight/></Link></Button></section>;}
export function StudioFooter(){return <footer className="site-footer"><div className="footer-top"><Wordmark/><p className="footer-copy">Thoughtful post-production.<br/>Beautifully finished. Quietly confident.</p><nav aria-label="Footer navigation" className="flex flex-wrap gap-5 text-xs">{navigation.slice(1).map(item=><Link key={item.to} to={item.to}>{item.label}</Link>)}<Link to="/terms-and-conditions">Terms &amp; Conditions</Link><Link to="/privacy-policy">Privacy Policy</Link><Link to="/data-processing-schedule">Data Processing Schedule</Link><Link to="/refund-policy">Refund Policy</Link></nav></div><div className="footer-bottom"><span>© {new Date().getFullYear()} ORVELL Studio</span><SocialLinks/><span>Wedding photography post-production · United Kingdom</span></div></footer>;}
const socials = [
  { label: 'Instagram', href: 'https://www.instagram.com/orve.ll/', Icon: Instagram },
  { label: 'Facebook', href: 'https://www.facebook.com/61598154204263/', Icon: Facebook },
];
/** Plain links: nothing from Instagram or Facebook loads until a visitor chooses to open one. */
function SocialLinks(){return <nav aria-label="Social media" className="footer-social">{socials.map(item=><a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer"><item.Icon strokeWidth={1.5} aria-hidden="true"/>{item.label}</a>)}</nav>;}
export function PageHeading({eyebrow,title,description}:{eyebrow:string;title:string;description:string}){return <div className="page-heading"><p className="eyebrow text-olive">{eyebrow}</p><h1>{title}</h1><p className="section-copy">{description}</p></div>;}
