// vinput click X Y | dbl X Y | rclick X Y | ctrlclick X Y | scroll X Y N | ctrlscroll X Y N | drag X1 Y1 X2 Y2 | move X Y | press X Y | release X Y | type TEXT | key [ctrl+][shift+][alt+]NAME | sleep MS  (chained)
use std::{io::Write, os::fd::AsFd, thread::sleep, time::Duration, fmt::Write as _};
use wayland_client::{globals::{registry_queue_init, GlobalListContents}, protocol::{wl_registry, wl_seat, wl_pointer::{ButtonState, Axis}}, Connection, Dispatch, QueueHandle, delegate_noop};
use wayland_protocols_wlr::virtual_pointer::v1::client::{zwlr_virtual_pointer_manager_v1::ZwlrVirtualPointerManagerV1 as PM, zwlr_virtual_pointer_v1::ZwlrVirtualPointerV1 as P};
use wayland_protocols_misc::zwp_virtual_keyboard_v1::client::{zwp_virtual_keyboard_manager_v1::ZwpVirtualKeyboardManagerV1 as KM, zwp_virtual_keyboard_v1::ZwpVirtualKeyboardV1 as K};
struct A;
impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for A { fn event(_:&mut A,_:&wl_registry::WlRegistry,_:wl_registry::Event,_:&GlobalListContents,_:&Connection,_:&QueueHandle<A>){} }
delegate_noop!(A: ignore wl_seat::WlSeat); delegate_noop!(A: PM); delegate_noop!(A: P); delegate_noop!(A: KM); delegate_noop!(A: K);
const NAMED:&[&str]=&["Return","BackSpace","Tab","Escape","Left","Right","Up","Down","Home","End","Delete","F12","F5","F7","F8","F1","F2","F10","Menu","space"];
fn main(){
  let size=std::env::var("UI_SIZE").unwrap_or("1400x900".into()); let (w,h_)=size.split_once('x').unwrap(); let (w,hh):(u32,u32)=(w.parse().unwrap(),h_.parse().unwrap());
  let c=Connection::connect_to_env().unwrap(); let (g,mut q)=registry_queue_init::<A>(&c).unwrap(); let h=q.handle();
  let seat:wl_seat::WlSeat=g.bind(&h,1..=5,()).unwrap();
  let p=g.bind::<PM,_,_>(&h,1..=1,()).unwrap().create_virtual_pointer(Some(&seat),&h,());
  let k=g.bind::<KM,_,_>(&h,1..=1,()).unwrap().create_virtual_keyboard(&seat,&h,());
  // keymap: printable ascii 1:1 on keycodes 8+, then named keys, then modifiers
  let mut syms:Vec<String>=(0x21u32..0x7f).map(|c|format!("U{:04X}",c)).collect(); syms.extend(NAMED.iter().map(|s|s.to_string()));
  let n=syms.len(); let mut m=String::from("xkb_keymap { xkb_keycodes \"x\" { minimum = 8; maximum = 255;\n");
  for i in 0..n+3 { writeln!(m,"<K{}> = {};",i,i+9).unwrap(); }
  m+="}; xkb_types \"x\" { include \"complete\" }; xkb_compatibility \"x\" { include \"complete\" }; xkb_symbols \"x\" {\n";
  for (i,s) in syms.iter().enumerate(){ writeln!(m,"key <K{}> {{ [ {} ] }};",i,s).unwrap(); }
  writeln!(m,"key <K{}> {{ [ Control_L ] }}; key <K{}> {{ [ Shift_L ] }}; modifier_map Control {{ <K{}> }}; modifier_map Shift {{ <K{}> }}; key <K{}> {{ [ Alt_L ] }}; modifier_map Mod1 {{ <K{}> }};",n,n+1,n,n+1,n+2,n+2).unwrap(); m+="}; };\0";
  let mut f=tempfile::tempfile().unwrap(); f.write_all(m.as_bytes()).unwrap(); k.keymap(1,f.as_fd(),m.len() as u32);
  q.roundtrip(&mut A).unwrap(); sleep(Duration::from_millis(300));
  let mut t=0u32; let mut fl=|ms:u64|{ q.roundtrip(&mut A).unwrap(); sleep(Duration::from_millis(ms)); };
  let a:Vec<String>=std::env::args().skip(1).collect(); let mut i=0;
  let num=|s:&String|s.parse::<f64>().unwrap() as u32;
  while i<a.len(){ match a[i].as_str(){
    op@("click"|"dbl"|"ctrlclick"|"rclick")=>{ let b=if op=="rclick"{0x111}else{0x110}; let(x,y)=(num(&a[i+1]),num(&a[i+2])); i+=3;
      p.motion_absolute(t,x,y,w,hh); p.frame(); fl(80); t+=80;
      if op=="ctrlclick"{k.key(t,n as u32+1,1);k.modifiers(4,0,0,0);fl(30)}
      for _ in 0..(if op=="dbl"{2}else{1}){ p.button(t,b,ButtonState::Pressed); p.frame(); fl(30); t+=30; p.button(t,b,ButtonState::Released); p.frame(); fl(40); t+=40; }
      if op=="ctrlclick"{k.key(t,n as u32+1,0);k.modifiers(0,0,0,0);fl(30)} }
    op@("scroll"|"ctrlscroll")=>{ let c=op=="ctrlscroll"; p.motion_absolute(t,num(&a[i+1]),num(&a[i+2]),w,hh);p.frame();fl(50);
      if c{k.key(t,n as u32+1,1);k.modifiers(4,0,0,0);fl(30)} p.axis(t,Axis::VerticalScroll,a[i+3].parse().unwrap());p.frame();fl(200);t+=200; if c{k.key(t,n as u32+1,0);k.modifiers(0,0,0,0);fl(30)} i+=4;}
    "move"=>{ p.motion_absolute(t,num(&a[i+1]),num(&a[i+2]),w,hh);p.frame();fl(50);t+=50;i+=3;}
    op@("press"|"release")=>{ p.motion_absolute(t,num(&a[i+1]),num(&a[i+2]),w,hh);p.frame();fl(80);
      p.button(t,0x110,if op=="press"{ButtonState::Pressed}else{ButtonState::Released});p.frame();fl(80);t+=80;i+=3;}
    "drag"=>{ let v:Vec<u32>=a[i+1..i+5].iter().map(num).collect(); i+=5;
      p.motion_absolute(t,v[0],v[1],w,hh);p.frame();fl(80); p.button(t,0x110,ButtonState::Pressed);p.frame();fl(30);
      for s in 1..=10i64 { let at=|a:u32,b:u32|(a as i64+(b as i64-a as i64)*s/10) as u32; t+=16; p.motion_absolute(t,at(v[0],v[2]),at(v[1],v[3]),w,hh);p.frame();fl(16); }
      p.button(t,0x110,ButtonState::Released);p.frame();fl(80);t+=80;}
    "type"=>{ for c in a[i+1].chars(){ let code=match c{' '=>n-1,'\n'=>94,c=>c as usize-0x21} as u32+1; k.key(t,code,1);fl(12);k.key(t+10,code,0);fl(12);t+=24;} i+=2;}
    "key"=>{ let mut s=a[i+1].as_str(); let mut mo=0; loop{ if let Some(r)=s.strip_prefix("ctrl+"){s=r;mo|=4}else if let Some(r)=s.strip_prefix("shift+"){s=r;mo|=1}else if let Some(r)=s.strip_prefix("alt+"){s=r;mo|=8}else{break} }
      let code=(NAMED.iter().position(|x|*x==s).map(|x|x+94).unwrap_or_else(||s.chars().next().unwrap() as usize-0x21)) as u32+1;
      k.modifiers(mo,0,0,0);k.key(t,code,1);fl(30);k.key(t+30,code,0);k.modifiers(0,0,0,0);fl(60);t+=90;i+=2;}
    "sleep"=>{fl(num(&a[i+1]) as u64);i+=2;}
    x=>panic!("{x}") } }
  fl(200);
}
