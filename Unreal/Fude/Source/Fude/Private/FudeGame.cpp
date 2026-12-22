#include "FudeGame.h"
#include "FudeControls.h"
#include <sstream>
#include <cstdlib>

namespace Fude
{
namespace
{
std::vector<std::string> Split(const std::string& line)
{
    std::vector<std::string> fields;
    size_t i = 0;
    for (;;)
    {
        const auto end = line.find('\t',i);
        fields.push_back(line.substr(i,end-i));
        if (end == std::string::npos) return fields;
        i = end+1;
    }
}

int Number(const std::string& s)
{
    if (s.empty() || s.size()>6 || s.find_first_not_of("0123456789")!=std::string::npos) return -1;
    return std::atoi(s.c_str());
}

bool CanStand(const Chapter& c, int x, int y)
{
    return x>=0 && y>=0 && x<c.Width && y<c.Height &&
           c.Solid[y*c.Width+x]=='0' && !(x==c.TeacherX && y==c.TeacherY) && !(x==c.BossX && y==c.BossY);
}


// One flood fill for both click navigation and the optional region reward.
std::vector<int> Paths(const Chapter& c, int x, int y, int& pickup)
{
    std::vector<int> parent(c.Solid.size(),-1);
    const int root=y*c.Width+x;
    std::vector<int> queue{root};
    parent[root]=root;
    for (size_t i=0;i<queue.size();++i)
    {
        const int from=queue[i];
        const int u=from%c.Width, v=from/c.Width;
        if (pickup<0 && std::abs(u-x)+std::abs(v-y)>=7 && std::abs(u-x)<=9 && std::abs(v-y)<=4)
            pickup=from;
        for (int j=0;j<4;++j)
        {
            const int nx=u+(j==0)-(j==1), ny=v+(j==2)-(j==3), next=ny*c.Width+nx;
            if (CanStand(c,nx,ny) && parent[next]<0)
            {
                parent[next]=from;
                queue.push_back(next);
            }
        }
    }
    return parent;
}

}

bool Game::Load(const std::string& book)
{
    *this = Game{};
    std::istringstream input(book);
    std::string line;
    if (!std::getline(input,line) || line.find("FUDE1")==std::string::npos) return false;
    while (std::getline(input,line))
    {
        if (!line.empty() && line.back()=='\r') line.pop_back();
        if (line.empty()) continue;
        const auto f = Split(line);
        if (f[0]=="R" && f.size()==14)
        {
            Chapter c;
            c.Id=Number(f[1]); c.Width=Number(f[2]); c.Height=Number(f[3]);
            c.StartX=Number(f[4]); c.StartY=Number(f[5]);
            c.TeacherX=Number(f[6]); c.TeacherY=Number(f[7]); c.BossX=Number(f[8]); c.BossY=Number(f[9]);
            c.Name=f[10]; c.Japanese=f[11]; c.Guardian=f[12]; c.Solid=f[13];
            if (c.Id<1 || c.Id>12 || c.Width<20 || c.Height<12 || c.Width>512 || c.Height>512 ||
                static_cast<int>(c.Solid.size())!=c.Width*c.Height || !CanStand(c,c.StartX,c.StartY)) return false;
            Paths(c,c.StartX,c.StartY,c.Scroll);
            if (c.Scroll<0) return false;
            World.push_back(std::move(c));
        }
        else if (f[0]=="L" && f.size()==4 && !World.empty())
        {
            World.back().Lessons.push_back(static_cast<int>(Decks.size()));
            Decks.push_back({static_cast<int>(World.size())-1,Number(f[3])/10.0,f[1],f[2],{}});
        }
        else if (f[0]=="W" && f.size()==6 && !Decks.empty())
            Decks.back().Words.push_back({f[1],f[2],f[3],f[4],f[5]});
        else if (f[0]=="G" && f.size()==6)
            Font[f[1]]={Number(f[2]),Number(f[3]),Number(f[4]),Number(f[5])};
        else return false;
    }
    if (World.size()!=12 || Decks.size()!=42 || !Font.count("?")) return false;
    for (const auto& c:World) if (c.Lessons.empty() || c.Lessons.size()>6) return false;
    for (const auto& d:Decks) if (d.Words.size()<3 || d.Words.size()>100) return false;
    Stars.assign(Decks.size(),0);
    Enter(0);
    return true;
}

void Game::Enter(int index)
{
    Area=index;
    X=World[index].StartX; Y=World[index].StartY;
    Walk=Face=0;
    SlideX=SlideY=Delay=0;
    Moving=false;
}

std::string Game::Save() const
{
    // A defeat keeps the completed phase. Replaying a draft never awards XP.
    std::ostringstream s;
    s << "F1 " << Xp << ' ' << Shards << ' ' << Area << ' ' << X << ' ' << Y << ' '
      << Fought << ' ' << Scrolls << ' ' << BossHits/4*4 << ' ' << Seed << ' ' << Draft << ' ';
    for (int n:Stars) s << n;
    if (Draft>=0) s << ' ' << Trial.Actions();
    return s.str();
}

bool Game::Restore(const std::string& save)
{
    if (save.empty() || save.size()>4096 || World.empty()) return false;
    std::istringstream in(save);
    std::string version, stars, actions, extra;
    int xp, shards, area, x, y, cleared, scrolls, hits, draft;
    unsigned seed;
    if (!(in>>version>>xp>>shards>>area>>x>>y>>cleared>>scrolls>>hits>>seed>>draft>>stars) ||
        version!="F1" || xp<0 || xp>100000000 || shards<0 || shards>100000000 ||
        area<0 || area>=static_cast<int>(World.size()) || area>cleared || scrolls<0 || scrolls>=4096 ||
        cleared>static_cast<int>(World.size()) || (hits!=0 && hits!=4) ||
        !CanStand(World[area],x,y) || draft< -1 || draft>=static_cast<int>(Decks.size()) ||
        stars.size()!=Decks.size() || stars.find_first_not_of("0123")!=std::string::npos) return false;
    bool gap=false;
    for (size_t i=0;i<stars.size();++i)
    {
        if (stars[i]=='0') gap=true;
        if ((stars[i]!='0' && (gap || Decks[i].Area>cleared)) || (gap && Decks[i].Area<cleared)) return false;
    }
    Lesson restored;
    if (draft>=0)
    {
        const int region=Decks[draft].Area;
        if (region!=area || (draft>0 && stars[draft-1]=='0') || !(in>>actions) ||
            !restored.Restore(Decks[draft].Words,seed,actions,region<2,region==0) || restored.Done()) return false;
    }
    if (in>>extra) return false;
    Trial=std::move(restored);
    Xp=xp; Shards=shards; Scrolls=scrolls; Fought=cleared; Seed=seed; Draft=draft; BossHits=hits;
    for (size_t i=0;i<stars.size();++i) Stars[i]=stars[i]-'0';
    Enter(area);
    X=x; Y=y;
    Show(Page::Title);
    Dirty=false;
    return true;
}

void Game::Show(Page screen)
{
    if (Mode==Page::Field && Moving) { Dirty=true; Moving=false; }
    Route.clear();
    Mode=screen; Cursor=0;
    Buttons.clear();
}

int Game::NextLesson(int region) const
{
    for (int i:World[region].Lessons) if (!Stars[i]) return i;
    return -1;
}

void Game::Begin(int index)
{
    if (index<0 || index>=static_cast<int>(Decks.size())) return;
    if (Draft>=0) index=Draft;
    const auto& d=Decks[index];
    if (d.Area>Fought || (!Stars[index] && NextLesson(d.Area)!=index)) return;
    if (Area!=d.Area) Enter(d.Area);
    Current=index;
    if (Draft<0)
    {
        ++Seed;
        if (!Trial.Start(d.Words,Seed,Area<2,Area==0)) return;
        Draft=index;
    }
    Show(Page::Study);
    Dirty=true;
}

void Game::ContinueJourney()
{
    if (Draft>=0) return Begin(Draft);
    if (Area<Fought && Fought<static_cast<int>(World.size())) Enter(Fought);
    const int next=NextLesson(Area);
    if (next>=0) return Begin(next);
    if (Fought==static_cast<int>(World.size())) { Journal=Area; return Show(Page::Book); }
    Challenge();
}

void Game::Ask()
{
    // A guardian only asks about words already studied in this region.
    const auto& choices=World[Area].Lessons;
    BossQuestion=choices[BossHits%choices.size()];
    const auto& words=Decks[BossQuestion].Words;
    std::minstd_rand rng(++Seed);
    BossCorrect=static_cast<int>(rng()%3);
    int index=static_cast<int>(rng()%words.size());
    BossOptions[BossCorrect]=index;
    for(int k=1;k<3;++k)
    {
        for(size_t j=0;j<words.size();++j)
        {
            index=(index+1)%static_cast<int>(words.size());
            bool duplicate=false;
            for(int p=0;p<k;++p)
            {
                const auto& other=words[BossOptions[(BossCorrect+p)%3]];
                if(words[index].En==other.En || words[index].Jp==other.Jp) duplicate=true;
            }
            if (!duplicate) break;
        }
        BossOptions[(BossCorrect+k)%3]=index;
    }
    Pick=-1;
    Cursor=0;
}

void Game::Challenge()
{
    Life=4+((Scrolls>>Area)&1);
    BossHits=BossHits/4*4;
    Show(Page::Fight);
    Ask();
    Sound=5; Dirty=true;
}

void Game::Confirm(int option)
{
    if (Mode==Page::Study)
    {
        if (!Trial.IsMeet() && Trial.Picked()<0)
        {
            if (!Trial.Answer(option)) return;
            Sound=option==Trial.CorrectIndex()?2:3;
        }
        else
        {
            if (!Trial.Next()) return;
            if (Trial.Done())
            {
                Earned=RewardFor(Trial.Score(),Trial.Total(),Stars[Current],Decks[Current].Bonus);
                Stars[Current]=std::max(Stars[Current],Earned.Stars);
                Xp+=Earned.Xp; Shards+=Earned.Shards;
                Draft=-1;
                Show(Page::Result);
                Sound=Earned.Stars?4:3;
            }
        }
        Dirty=true;
        Cursor=0;
    }
    else if (Mode==Page::Fight)
    {
        if (Pick<0)
        {
            if (option<0 || option>=3) return;
            Pick=option;
            Sound=Pick==BossCorrect?2:3;
            return;
        }
        if (Pick==BossCorrect) ++BossHits;
        else --Life;
        Dirty=true;
        if (BossHits==8)
        {
            Xp+=120; Shards+=24;
            ++Fought;
            BossHits=0;
            Show(Page::Victory); Sound=4;
        }
        else if (!Life)
        {
            BossHits=BossHits/4*4;
            Show(Page::Defeat); Sound=3;
        }
        else Ask();
    }
}

void Game::Act(int action)
{
    Sound=1;
    if (action>=FirstDeck) return Begin(action-FirstDeck);
    switch(action)
    {
        case Continue: ContinueJourney(); break;
        case Explore:
            if (Fought>Area && Fought<static_cast<int>(World.size()) && Draft<0) Enter(Fought);
            Show(Page::Field); Dirty=true; break;
        case OpenBook: Journal=Area; Show(Page::Book); break;
        case Home: Show(Page::Title); break;
        case Exit: Quit=true; break;
        case Full: Fullscreen=true; break;
        case Pause: Behind=Mode; Show(Page::Pause); break;
        case Resume: Show(Behind); break;
        case Retry: Begin(Current); break;
        case PreviousPage: if (Journal>0) --Journal; Cursor=0; break;
        case NextPage: if (Journal<std::min(11,Fought)) ++Journal; Cursor=0; break;
        case 10: Confirm(Cursor); break;
        default: if(action>=1 && action<=4) Confirm(action-1); break;
    }
}

void Game::Key(int code)
{
    if (code==13) return Act(Full);
    if (code==11)
    {
        if (Mode==Page::Pause) return Act(Resume);
        if (Mode==Page::Book || Mode==Page::Result || Mode==Page::Victory || Mode==Page::Defeat)
            return Act(Explore);
        return Act(Pause);
    }
    if (Mode==Page::Field || Mode==Page::Title)
    {
        if (code==12) return Act(OpenBook);
        if (Mode==Page::Field && code==10) return Act(Continue);
    }
    if (Mode==Page::Book && (code==14 || code==15)) return Act(code==14?PreviousPage:NextPage);
    if (code>=1 && code<=4 && ((Mode==Page::Study && !Trial.IsMeet() && Trial.Picked()<0)
        || (Mode==Page::Fight && Pick<0))) return Act(code);
    if (Buttons.empty()) return;
    const int n=static_cast<int>(Buttons.size());
    if (code>=14 && code<=17)
    {
        if (Mode==Page::Field) return;
        Cursor=(Cursor+n+((code==14 || code==16)?-1:1))%n;
    }
    if (code==10 && Cursor<n) Act(Buttons[Cursor].Action);
}

void Game::Click(float x,float y)
{
    for (const auto& b:Buttons)
        if (x>=b.X && y>=b.Y && x<b.X+b.W && y<b.Y+b.H) return Act(b.Action);
    if (Mode!=Page::Field || x<0 || y<0 || x>=1280 || y>=720) return;
    const auto& c=World[Area];
    const int tx=static_cast<int>(std::floor((x+OriginX)/48.f));
    const int ty=static_cast<int>(std::floor((y+OriginY)/48.f));
    if (tx==c.TeacherX && ty==c.TeacherY) return Act(OpenBook);
    if (tx==c.BossX && ty==c.BossY) return Act(Continue);
    if (!CanStand(c,tx,ty)) return;
    int dummy=0;
    const auto parent=Paths(c,X,Y,dummy);
    const int destination=ty*c.Width+tx;
    if (parent[destination]<0) return;
    Route.clear();
    for (int cell=destination; cell!=Y*c.Width+X; cell=parent[cell]) Route.push_back(cell);
}

void Game::Update(float delta,int dx,int dy)
{
    const float dt=std::clamp(delta,0.f,.1f);
    Time+=dt;
    Delay=std::max(0.f,Delay-dt);
    if (Mode!=Page::Field) return;
    SlideX*=std::max(0.f,1.f-20.f*dt);
    SlideY*=std::max(0.f,1.f-20.f*dt);
    const auto& c=World[Area];
    if (dx || dy) Route.clear();
    else if (!Route.empty())
    {
        if (Delay>0) return;
        dx=Route.back()%c.Width-X; dy=Route.back()/c.Width-Y;
        Route.pop_back();
    }
    if (dx) dy=0;
    if (!dx && !dy)
    {
        Delay=0;
        if (Moving) Dirty=true;
        Moving=false;
        return;
    }
    if (Delay>0) return;
    dx=std::clamp(dx,-1,1);
    dy=std::clamp(dy,-1,1);
    Face=dx<0?1:dx>0?2:dy<0?3:0;
    if (CanStand(World[Area],X+dx,Y+dy))
    {
        SlideX=-static_cast<float>(dx); SlideY=-static_cast<float>(dy);
        X+=dx; Y+=dy;
        Walk=(Walk+1)%4; Moving=true;
        if (Y*c.Width+X==c.Scroll && !(Scrolls & (1<<Area)))
        {
            Scrolls|=1<<Area;
            Sound=4; Dirty=true;
        }
        Delay=.148f;
    }
}
}
