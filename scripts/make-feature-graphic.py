# Play Store feature graphic (1024x500). Card images come from the deck exports; output path below.
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math, random
W,H=1024,500
bg=Image.new('RGB',(W,H))
d=ImageDraw.Draw(bg)
for y in range(H):  # radial-ish felt
    for x in range(0,W,4):
        r=math.hypot((x-700)/W,(y-250)/H)
        g=int(110-70*r); d.line([(x,y),(x+3,y)],fill=(0,max(g,40),0))
img=bg.convert('RGBA')
cards=['5H','6H','7H','8H','JOKER']
D='/home/claude/deckimg/'
cx,cy=760,560
for i,c in enumerate(cards):
    im=Image.open(D+c+'.png').convert('RGBA').resize((170,230))
    ang=(i-2)*13
    # shadow
    sh=Image.new('RGBA',(190,250),(0,0,0,0)); ImageDraw.Draw(sh).rounded_rectangle([10,10,180,240],10,fill=(0,0,0,110))
    sh=sh.filter(ImageFilter.GaussianBlur(6))
    for layer,off in ((sh,(8,8)),(im,(0,0))):
        r=layer.rotate(-ang,expand=True,resample=Image.BICUBIC)
        rad=math.radians(ang); px=cx+330*math.sin(rad)-r.width/2+off[0]; py=cy-330*math.cos(rad)-r.height/2+off[1]
        img.alpha_composite(r,(int(px),int(py)))
# coins
def coin(x,y,s):
    c=Image.new('RGBA',(s,s),(0,0,0,0)); cd=ImageDraw.Draw(c)
    cd.ellipse([0,0,s-1,s-1],fill=(184,134,11)); cd.ellipse([3,3,s-4,s-4],fill=(255,200,40)); cd.ellipse([s*.22,s*.22,s*.78,s*.78],outline=(200,150,20),width=max(2,s//14))
    img.alpha_composite(c,(x,y))
random.seed(4)
for x,y,s in [(560,40,46),(612,92,34),(905,40,40),(955,120,30),(520,150,28),(980,300,44),(600,400,36)]: coin(x,y,s)
dr=ImageDraw.Draw(img)
fB='/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'; fS='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; fSB='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def txt(xy,t,f,fill,sh=True):
    if sh: dr.text((xy[0]+3,xy[1]+3),t,font=f,fill=(0,0,0,150))
    dr.text(xy,t,font=f,fill=fill)
txt((56,95),'Indian',ImageFont.truetype(fB,78),(255,255,255))
txt((56,180),'Rummy',ImageFont.truetype(fB,96),(255,204,51))
txt((60,310),'13-card rummy · gold-coin edition',ImageFont.truetype(fS,28),(235,245,235))
txt((60,352),'Play offline vs a self-trained AI',ImageFont.truetype(fSB,28),(255,255,255))
img.convert('RGB').save('/tmp/gfx/feature-graphic-1024x500.png')
