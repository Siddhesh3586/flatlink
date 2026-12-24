/* UNIQUE ANIMATION: chat bubbles pop, listing settles. Safe: no-op without GSAP / reduced-motion, never hides content in CSS. */
(function(){"use strict";if(window.__uniqueAnimDone)return;window.__uniqueAnimDone=true;
var gsap=window.gsap;if(!gsap)return;
if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
var hasST=typeof window.ScrollTrigger!=="undefined";if(hasST)gsap.registerPlugin(window.ScrollTrigger);
var CFG={hx:0,hy:-12,x:0,y:22,rot:-1.2,skew:0,scale:.94,dur:.65,stagger:.11,ease:'back.out(1.7)'};
function visible(el){var r=el.getBoundingClientRect();return r.width>0&&r.height>0}
function run(){
 var header=document.querySelector("header,.topbar,.app-header,.nav");
 if(header&&visible(header))gsap.from(header,{x:CFG.hx,y:CFG.hy,autoAlpha:0,duration:.55,ease:CFG.ease,clearProps:"transform,opacity,visibility"});
 var hero=document.querySelector(".hero,.screen.active,.pin-card,.view-root");
 if(hero){var bits=[].slice.call(hero.querySelectorAll("h1,.eyebrow,.subtitle,.sub,.hero-cta,.wa-msg,.phone,.card")).filter(visible).slice(0,7);
  if(bits.length)gsap.from(bits,{x:CFG.x,y:CFG.y,rotation:CFG.rot,skewX:CFG.skew,scale:CFG.scale,autoAlpha:0,duration:CFG.dur,stagger:CFG.stagger,ease:CFG.ease,clearProps:"transform,opacity,visibility"});}
 if(hasST){var targets=[].slice.call(document.querySelectorAll("main section > h2,.card,.panel,.price-card,.feature-card,.stat,.tile")).filter(function(el){return visible(el)&&!(hero&&hero.contains(el))&&!el.closest("[hidden],.modal,.sheet,dialog")});
  targets=targets.filter(function(el,i){return !targets.some(function(o,j){return j!==i&&o.contains(el)})});
  if(targets.length){gsap.set(targets,{x:CFG.x,y:CFG.y,rotation:CFG.rot,skewX:CFG.skew,autoAlpha:0});
   window.ScrollTrigger.batch(targets,{start:"top 94%",once:true,onEnter:function(b){gsap.to(b,{x:0,y:0,rotation:0,skewX:0,autoAlpha:1,duration:CFG.dur,stagger:CFG.stagger,ease:CFG.ease,overwrite:true,clearProps:"transform,opacity,visibility"})}});
   setTimeout(function(){targets.forEach(function(el){if(gsap.getProperty(el,"opacity")===0)gsap.set(el,{clearProps:"transform,opacity,visibility"})})},3500);}}
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();
