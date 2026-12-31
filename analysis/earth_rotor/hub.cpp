// Independent planar verification. SI. Fixed material point at the hub, not the moving mass centroid.
// Each call propagates one held control block or a loaded swing. Dormand-Prince 5th order formula.
#include <cmath>
#include <algorithm>
#include <array>
using namespace std;
constexpr double mu=3.986004418e14, R=6371000, j=.5*1.08262668e-3*6378137.*6378137., earth=7.292115e-5;
struct V{
 double x,y;
 V operator+(V q)const{return{x+q.x,y+q.y};}
 V operator-(V q)const{return{x-q.x,y-q.y};}
 V operator*(double k)const{return{x*k,y*k};}
 double dot(V q)const{return x*q.x+y*q.y;}
 double sq()const{return dot(*this);}
 double norm()const{return sqrt(sq());}
 V perp()const{return{-y,x};}
};
using Y=array<double,8>; // hub x,y,vx,vy, angle, spin, propellant remaining, energy bus
struct Point{double s,m,cd,line;};
struct Command{double f,md,kw,n1,n2,k1,k2,amps,la,lb,res,alt,gate,off,t1,t2,sw,rate;};
double rho(double h){
 const double cut[]={0,80,100,110,120,130,140,150,160,180,200,250,300,350,400,450,500,600};
 const double d[]={1.2,1.85e-5,5.6e-7,9.71e-8,2.22e-8,8.15e-9,3.83e-9,2.08e-9,1.23e-9,5.19e-10,2.54e-10,6.07e-11,1.92e-11,6.98e-12,2.80e-12,1.18e-12,5.22e-13,1.14e-13};
 h=max(0.,h/1000); if(h>=600)return 0;
 int i=16;while(cut[i]>h)--i;
 return d[i]*pow(d[i+1]/d[i],(h-cut[i])/(cut[i+1]-cut[i]));
}
double sig(double a){return .5+.5*tanh(a);}
struct Sim{
 const Point *p; int count; Command cmd;
 double total,first,second,L,negative,et,limit;
 double low=1e15,peak=0,slack=1e20,peakbus=0,tau=0,maxth=0;
 bool thrust=false;
 double event(const Y &y,bool loaded)const{
   V r{y[0],y[1]},v{y[2],y[3]},e{cos(y[4]),sin(y[4])};
   double b=loaded? L:first/(total+y[6]); r=r+e*b;v=v+e.perp()*(y[5]*b);
   return loaded ? .5*v.sq()-mu*(1+j/r.sq())/r.norm()-et : r.dot(v);
 }
 Y deriv(const Y &y,bool sample=false){
   double w=y[5],M=total+y[6],c=first/M;
   V r{y[0],y[1]},v{y[2],y[3]},e{cos(y[4]),sin(y[4])},n=e.perp(),F{0,0};
   double moment=0,dm=0,power=0,project[128];
   for(int i=0;i<count;i++){
     double s=p[i].s, m=p[i].m+(i==0?y[6]:0);
     V x=r+e*s;double rr=x.sq(),a=sqrt(rr);
     V f=x*(-mu*m*(1+3*j/rr)/(rr*a));
     if(a<R+600000 && p[i].cd>0){
       V air=v+n*(w*s)-x.perp()*earth;
       f=f-air*(.5*rho(a-R)*p[i].cd*air.norm());
     }
     F=F+f;moment+=s*n.dot(f);
     if(sample)project[i]=f.dot(e);
   }
   if(thrust){
     double a=r.norm(); V t=r.perp()*(1/a);
     double H=r.perp().dot(v),nu=atan2(abs(H*r.dot(v)),H*H-mu*a);
     double z=cmd.k1*sig((cmd.n1-nu)*50)+cmd.k2*sig((nu-M_PI+cmd.n2)*50);
     F=F+t*(z*cmd.f); power=abs(z)*1000*cmd.kw;
     dm=abs(z)*cmd.md+abs(tau)*cmd.rate;
     moment+=tau;
     if(sample)maxth=max(maxth,abs(z));
     if(cmd.amps>0){
       double b=r.dot(e)/a,I=copysign(cmd.amps*sig(50*(abs(b)-cmd.gate))*sig((cmd.alt+R-a)/30000),b);
       power+=I*I*cmd.res;
       for(double width:{cmd.la,-cmd.lb}){
         V x=r+e*(.5*width); double B=3e-5*pow(R/x.norm(),3),f=I*B*abs(width);
         power+=f*n.dot(v+n*(.5*w*width)-x.perp()*earth);
         F=F+n*f;moment+=.5*width*f;
       }
     }
   }
   double alpha=(moment-c*n.dot(F))/(second-first*c);
   V a=F*(1/M)+e*(c*w*w)-n*(c*alpha);
   if(sample){
    peakbus=max(peakbus,power);
    double closest=clamp(-r.dot(e),negative,L);
    low=min(low,(r+e*closest).norm()-R);
    double accum[2]={},along=e.dot(a);
    for(int i=count-1;i>0;i--){
      double s=p[i].s,sg=s>0?1:-1;
      double df=sg*(project[i]-p[i].m*(along-w*w*s));
      double &t=accum[s<0];
      if(p[i].line>0) peak=max(peak,(t+.5*df)/(p[i].line*limit));
      t+=df;slack=min(slack,t);
    }
   }
   return {v.x,v.y,a.x,a.y,w,alpha,-dm,power};
 }
 Y step(Y y,double h){
   Y k[6],a;
   static const double b[6][6]={
   {1./5},{3./40,9./40},{44./45,-56./15,32./9},
   {19372./6561,-25360./2187,64448./6561,-212./729},
   {9017./3168,-355./33,46732./5247,49./176,-5103./18656},
   {35./384,0,500./1113,125./192,-2187./6784,11./84}};
   for(int i=0;i<6;i++){
     k[i]=deriv(i?a:y);
     for(int d=0;d<8;d++){double sum=0;for(int l=0;l<=i;l++)sum+=b[i][l]*k[l][d];a[d]=y[d]+h*sum;}
   }return a;
 }
};
extern "C" int block(Point *p,int n,Command *cmd,double *state,double dt,int turns,double et,double limit,double *out,int sampling){
 if(n>=128||n<2||dt<=0)return -1;
 Sim s{};s.p=p;s.count=n;s.cmd=*cmd;s.et=et;s.limit=limit;
 for(int k=0;k<n;k++){s.total+=p[k].m;s.first+=p[k].m*p[k].s;s.second+=p[k].m*p[k].s*p[k].s;s.L=max(s.L,p[k].s);s.negative=min(s.negative,p[k].s);}
 Y y;copy(state,state+8,y.begin());double t=state[8],last=t;
 bool payload=turns==0;int left=payload?1:turns;
 double val=s.event(y,payload);
 while(left){
   if(t-last>(payload?5000:400000)||y[6]<0||!isfinite(val))return -2;
   double h=dt;
   s.thrust=!payload&&t<cmd->off;
   if(s.thrust){
     h=min(h,cmd->off-t);
     if(t<cmd->sw)h=min(h,cmd->sw-t);
     s.tau=t<cmd->sw?cmd->t1:cmd->t2;
   }
   if(sampling)s.deriv(y,true);
   Y yn=s.step(y,h); double v=s.event(yn,payload);
   if(v>=0&&val<0&&(payload||t-last>60)){
     --left;last=t;
     if(!left){
       double lo=0;for(int k=0;k<38;k++){double mid=.5*(lo+h);if(s.event(s.step(y,mid),payload)<0)lo=mid;else h=mid;}
       yn=s.step(y,h);
     }
   }
   t+=h;y=yn;val=v;
 }
 if(sampling)s.deriv(y,true);
 copy(y.begin(),y.end(),state);state[8]=t;out[0]=s.low;out[1]=s.peak;out[2]=s.slack;out[3]=s.peakbus;out[4]=s.maxth;return 0;
}
