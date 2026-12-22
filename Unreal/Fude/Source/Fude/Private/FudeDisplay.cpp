#include "FudeGame.h"
#include "FudeControls.h"

namespace Fude
{
namespace
{
constexpr unsigned White=0xffffff, Paper=0xfff7df, Ink=0x101833, Dark=0x080f22, Slate=0x253255;
constexpr unsigned Gold=0xffcf66, Muted=0xb6c5e1, Jade=0x75edca, Red=0xff9f9e;
std::string N(int n) { return std::to_string(n); }

void Actor(Surface& t,int row,int frame,float x,float y,float size)
{
    t.Image(1,x,y,size,size,16.f*frame,16.f*row,16,16,White,1);
}

void Guardian(Surface& t,int region,float x,float y,float size)
{
    t.Image(2,x,y,size,size,64.f*(region-1),0,64,64,White,1);
}

void Meter(Surface& t,float x,float y,float width,float part,unsigned colour=Jade)
{
    t.Box(x,y,width,7,0x354366,1);
    t.Box(x,y,std::round(width*std::clamp(part,0.f,1.f)),7,colour,1);
}
}

void Game::Label(Surface& t,const std::string& text,float x,float y,float size,
                 unsigned colour,int align,float maxWidth) const
{
    // One offline atlas covers both languages, independent of OS font packs.
    std::vector<const Glyph*> run;
    float total=0;
    for(size_t p=0;p<text.size();)
    {
        size_t end=p+1;
        while(end<text.size() && (text[end]&0xc0)==0x80) ++end;
        const auto it=Font.find(text.substr(p,end-p));
        const auto& g=it!=Font.end()?it->second:Font.find("?")->second;
        run.push_back(&g);
        total+=g.Advance;
        p=end;
    }
    const float scale=std::min(size/46.f,maxWidth/std::max(total,1.f));
    x-=total*scale*(align==0?.5f:align>0?1.f:0.f);
    for(const Glyph* g:run)
    {
        if(g->Width)
            t.Image(0,std::round(x+(g->Advance-g->Width)*.5f*scale),std::round(y-31*scale),
                    g->Width*scale,64*scale,static_cast<float>(g->X),static_cast<float>(g->Y),
                    static_cast<float>(g->Width),64,colour,1);
        x+=g->Advance*scale;
    }
}

void Game::Panel(Surface& t,float x,float y,float w,float h,unsigned edge)
{
    t.Box(x+5,y+7,w,h,Dark,.55f);
    t.Box(x,y,w,h,Dark,1);
    t.Box(x+3,y+3,w-6,h-6,edge,1);
    t.Box(x+5,y+5,w-10,h-10,Ink,.98f);
    t.Box(x+8,y+8,5,5,edge,1); t.Box(x+w-13,y+8,5,5,edge,1);
}

void Game::Option(Surface& t,int action,const std::string& text,float x,float y,float w,float h,bool focus,int state)
{
    const bool active=!state && (focus || Cursor==static_cast<int>(Buttons.size()));
    const unsigned border=state==2?Jade:state==3?Red:active?Gold:0x687ea3;
    const unsigned fill=state==2?0x123f43:state==3?0x52253d:active?Gold:Slate;
    t.Box(x,y+4,w,h,Dark,1);
    t.Box(x,y,w,h,border,1);
    t.Box(x+2,y+2,w-4,h-4,fill,1);
    t.Box(x+3,y+3,w-6,2,White,.18f);
    Label(t,text,x+w*.5f,y+h*.5f,std::min(h*.49f,26.f),
          state==2?Jade:state==3?Red:active?Ink:Paper,0,w-32);
    if (!state) Buttons.push_back({x,y,w,h,action});
}

void Game::Scene(Surface& t,bool title)
{
    const auto& c=World[Area];
    const float tile=title?52.f:48.f;
    const float px=(X+.5f+SlideX)*tile,py=(Y+.5f+SlideY)*tile;
    const float ox=std::round(std::clamp(px-640.f,0.f,std::max(0.f,c.Width*tile-1280)));
    const float oy=std::round(std::clamp(py-(title?385.f:360.f),-148.f,std::max(0.f,c.Height*tile-560)));
    OriginX=ox; OriginY=oy;
    const float scale=16.f/tile;
    const float top=std::max(-oy,0.f), bottom=std::min(720.f,c.Height*tile-oy);
    t.Box(0,0,1280,720,Dark,1);
    t.Image(2+c.Id,0,top,1280,bottom-top,ox*scale,(oy+top)*scale,1280*scale,(bottom-top)*scale,White,1);
    const int frame=static_cast<int>(Time*6)%4;
    const float wave=std::round(5*std::sin(Time*3));
    const float tx=(c.TeacherX+.5f)*tile-ox, ty=(c.TeacherY+.5f)*tile-oy;
    const float bx=(c.BossX+.5f)*tile-ox, by=(c.BossY+.5f)*tile-oy;
    const float mx=std::round(px-ox), my=std::round(py-oy);
    if (!title && !(Scrolls & (1<<Area)))
    {
        const float u=(c.Scroll%c.Width+.5f)*tile-ox, v=(c.Scroll/c.Width+.5f)*tile-oy;
        t.Box(u-20,v+15,40,5,Dark,.55f);
        Actor(t,6,3,u-22,v-26+wave,44);
        t.Box(u-24,v-19-wave,5,5,Gold,1);
        t.Box(u+20,v-12+wave,6,6,Paper,1);
    }
    if (!Route.empty())
    {
        const float u=(Route.front()%c.Width+.5f)*tile-ox,v=(Route.front()/c.Width+.5f)*tile-oy;
        t.Box(u-8,v-8,16,16,Gold,1); t.Box(u-5,v-5,10,10,Dark,1);
    }
    Actor(t,5,frame,tx-24,ty-32,48);
    Guardian(t,c.Id,bx-54,by-70+wave,108);
    t.Box(mx-18,my+8,36,9,Dark,.35f);
    Actor(t,Face,Moving?Walk:1,mx-24,my-33,48);
    Actor(t,4,frame,mx+22,my-52+wave,34);
    if (!title)
    {
        const bool learning=NextLesson(Area)>=0;
        const float ax=learning?tx:bx, ay=learning?ty-48:by-73;
        if(Area>=Fought) Actor(t,7,0,ax-14,ay-14+wave,28);
    }
    for(int i=0;i<30;++i)
    {
        float x=std::fmod(i*247.f+Time*(14+i%17),1300.f);
        float y=std::fmod(i*81.f+Time*(10+i%23)+std::sin(Time+i)*7+70,740.f);
        t.Box(std::round(x),std::round(y),i%3+3.f,3, i%2?0xffd0db:Paper,.79f);
    }
}

void Game::Draw(Surface& t)
{
    if (World.empty()) return;
    Content(t);
    if (!Saved)
    {
        t.Box(340,0,600,30,Dark,1);
        Label(t,"Saving unavailable. Keep this session open.",640,15,17,Red);
    }
}

void Game::Content(Surface& t)
{
    Buttons.clear();
    const auto& c=World[Area];
    const bool intro=Mode==Page::Title;
    const int frame=static_cast<int>(Time*6)%4;
    const float wave=std::round(std::sin(Time*3)*5);
    Scene(t,intro);
    if (intro)
    {
        t.Box(0,0,1280,720,Dark,.23f);
        t.Box(0,0,545,720,Dark,.95f);
        t.Box(545,0,4,720,Gold,1);
        t.Box(559,0,2,720,Gold,.64f);
        Actor(t,4,frame,223,46+wave,96);
        Label(t,"言葉の魔法",271,211,74,Gold);
        Label(t,"Kotoba no Mahō",271,300,54,Paper,0,452);
        Label(t,"THE MAGIC OF WORDS",271,365,23,Jade);
        t.Box(194,412,154,3,Gold,1);
        // Keep the title menu available by touch as well as by keyboard.
        const std::string go=Draft>=0?"Resume lesson":Fought==12?"Review your journey":Xp?"Continue":"Begin your first spell";
        Option(t,Continue,go,73,453,397,65);
        Option(t,Explore,Area ? "Explore the region" : "Explore the village",73,535,397,53);
        Label(t,"Enter   Select      L   Lessons",80,643,17,Muted,-1);
        Option(t,Pause,"Menu",348,621,121,43);
        return;
    }
    if (Mode==Page::Field)
    {
        Panel(t,25,32,477,97);
        Label(t,c.Name,49,65,26,Paper,-1,426);
        Label(t,c.Japanese,49,101,20,Gold,-1);
        Panel(t,938,32,314,97);
        const int level=LevelForXp(Xp);
        Label(t,"Lv "+N(level),962,65,24,Gold,-1);
        Label(t,N(Xp)+" XP",1228,65,21,Paper,1);
        Meter(t,962,96,266,float(Xp-XpForLevel(level))/(XpForLevel(level+1)-XpForLevel(level)));
        const bool bonus=(Scrolls & (1<<Area))!=0;
        Panel(t,510,48,420,59);
        Actor(t,6,bonus?1:3,532,60,34);
        Label(t,bonus?"Extra guardian heart earned":"Find the scroll for an extra heart",577,77,18,bonus?Jade:Gold,-1,330);
        Panel(t,25,584,1227,111);
        const int next=NextLesson(Area);
        const auto text=Draft>=0?"Resume  "+Decks[Draft].Title:next>=0?Decks[next].Title:
            Fought==12?std::string("All guardians cleared"):Area<Fought?"Travel to "+World[Fought].Name:"Face "+c.Guardian;
        Label(t,text,55,621,29,Paper,-1,538);
        Label(t,"Click or WASD   Move       L   Lessons",55,663,18,Muted,-1);
        Option(t,Continue,Fought==12 && Draft<0?"Review":"E   Continue",644,610,244,56);
        Option(t,OpenBook,"Book",903,610,145,56);
        Option(t,Pause,"Menu",1063,610,158,56);
        return;
    }
    t.Box(0,0,1280,720,Dark,.71f);
    if (Mode==Page::Pause)
    {
        Panel(t,381,74,518,570,Gold);
        Label(t,"Game menu",640,144,42);
        Option(t,Resume,"Return",443,205,394,58);
        Option(t,Explore,"Explore",443,283,394,58);
        Option(t,Full,"Toggle fullscreen",443,361,394,58);
        Option(t,Home,"Title screen",443,439,394,58);
        Option(t,Exit,"Quit",443,517,394,58);
        Label(t,"Lesson progress saves automatically.",640,609,17,Muted);
        return;
    }
    if (Mode==Page::Book)
    {
        const auto& chapter=World[Journal];
        Panel(t,213,50,854,622);
        Label(t,"LESSON BOOK     /     "+N(Journal+1)+" OF 12",640,93,18,Jade);
        Label(t,chapter.Name,640,145,35,Paper,0,765);
        float y=197;
        for(int i:chapter.Lessons)
        {
            const bool available=Draft>=0 ? i==Draft : (Stars[i] || NextLesson(Journal)==i);
            const auto title=(Draft==i?"Resume    ":"")+Decks[i].Title;
            if(available) Option(t,FirstDeck+i,title,278,y,565,48);
            else { t.Box(278,y,565,48,Slate,.7f); Label(t,title,560,y+24,22,Muted); }
            for(int j=0;j<3;++j) Actor(t,6,j<Stars[i]?0:2,863.f+j*41,y+7,34);
            y+=59;
        }
        if (Draft>=0) Label(t,"Finish the saved lesson to start another.",640,560,18,Gold);
        if (Journal>0) Option(t,PreviousPage,"Previous",281,594,217,46);
        Option(t,Explore,"Back to map",530,594,220,46);
        if (Journal<std::min(11,Fought)) Option(t,NextPage,"Next",782,594,217,46);
        return;
    }
    if (Mode==Page::Study || Mode==Page::Fight)
    {
        const bool fight=Mode==Page::Fight;
        const bool meet=!fight && Trial.IsMeet();
        const auto& w=fight?Decks[BossQuestion].Words[BossOptions[BossCorrect]]:Trial.Current();
        const int picked=fight?Pick:Trial.Picked(),correct=fight?BossCorrect:Trial.CorrectIndex();
        const bool japanese=fight || Trial.JapanesePrompt();
        Panel(t,146,45,988,626);
        Label(t,fight?c.Guardian:Decks[Current].Title,195,99,29,Paper,-1,640);
        if(fight)
        {
            for(int i=0;i<Life;++i) Actor(t,6,1,874+i*42.f,81,36);
            Meter(t,196,141,888,BossHits/8.f,Gold);
        }
        else
        {
            Label(t,N(Trial.StepIndex()+1)+" / "+N(Trial.StepCount()),1084,99,24,Gold,1);
            Meter(t,196,141,888,float(Trial.StepIndex()+1)/Trial.StepCount());
        }
        if(meet)
        {
            Actor(t,4,frame,279,266+wave,126);
            Label(t,"MEET THE WORD",640,208,19,Jade);
            Label(t,w.Jp,640,307,98,Paper,0,450);
            Label(t,w.Kana+"    /    "+w.Romaji,640,409,31,Gold,0,740);
            Label(t,w.En,640,477,39,Paper,0,810);
            Option(t,10,"Got it",446,552,388,70);
        }
        else
        {
            const int count=fight?3:Trial.ChoiceCount();
            const auto prompt=fight?"Hit "+N(BossHits+1)+" of 8    /    Checkpoint at 4":
                Trial.IsRetry()?std::string("SECOND CHANCE"):japanese?std::string("CHOOSE THE MEANING"):std::string("CHOOSE THE WORD");
            Label(t,prompt,640,194,20,Jade);
            if(fight) Guardian(t,c.Id,247,184+wave,148);
            const auto& question=japanese?w.Jp:w.En;
            Label(t,question,640,273,japanese?72.f:51.f,Paper,0,fight?455.f:792.f);
            if (japanese) Label(t,w.Kana,640,343,24,Gold);
            const float width=count==4?430.f:(884.f-(count-1)*16)/count;
            for (int i=0;i<count;++i)
            {
                const auto& choice=fight?Decks[BossQuestion].Words[BossOptions[i]]:Trial.Choice(i);
                const float x=198+(count==4?i%2:i)*(width+16);
                const float y=count==4?384+(i/2)*83.f:404.f;
                const int state=picked<0?0:i==correct?2:i==picked?3:1;
                Option(t,i+1,N(i+1)+"    "+(japanese?choice.En:choice.Jp),x,y,width,count==4?68:90,false,state);
            }
            if(picked<0)
                Label(t,fight?"Take your time. Each miss costs one heart.":"Choose a number, or use arrows and Enter.",640,592,22,Muted);
            else
            {
                Label(t,(picked==correct?"Correct!   ":"Review    ")+w.Jp+"   /   "+w.Romaji+"   /   "+w.En,198,591,25,picked==correct?Jade:Red,-1,607);
                Option(t,10,"Continue",833,557,245,65);
            }
        }
        Option(t,Pause,"Menu",1148,49,116,48);
        Label(t,"Esc   Menu",640,696,17,Paper);
        return;
    }
    Panel(t,246,85,788,553,Gold);
    if (Mode==Page::Result)
    {
        Label(t,Decks[Current].Title,640,148,25,Muted);
        Label(t,Earned.Stars?"Spell learned!":"Keep practising",640,229,54,Paper);
        for(int i=0;i<3;++i) Actor(t,6,i<Earned.Stars?0:2,500+i*104.f,286+wave,80);
        Label(t,N(Trial.Score())+" / "+N(Trial.Total())+" correct      +"+N(Earned.Xp)+" XP      Level "+N(LevelForXp(Xp)),640,415,26,Jade);
        Label(t,Earned.Stars?(Saved?"Your progress is saved.":"Progress is in memory only."):"Aim for "+N(Trial.Target())+" correct. You can try again.",640,471,21,Muted);
        Option(t,Earned.Stars?Continue:Retry,Earned.Stars?"Continue":"Try again",339,533,292,60);
        Option(t,Explore,"Explore",649,533,292,60);
    }
    else
    {
        const bool won=Mode==Page::Victory, final=won && Fought==12;
        Guardian(t,c.Id,546,109+wave,188);
        Label(t,final?"All twelve regions cleared!":won?c.Guardian+" defeated":"Rest and try again",640,338,44,Paper,0,695);
        Label(t,final?"All 42 lessons are open for review.":won?"Next   /   "+World[Fought].Name:
              BossHits?"Four hits saved. Resume with full hearts.":"Four hits earn a checkpoint.",640,429,25,Gold);
        Option(t,won?Explore:Continue,won?"Return to the map":"Try again",441,521,398,66);
    }
}
}
