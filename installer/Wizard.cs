using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

sealed partial class Setup {
    enum Page { Welcome, Options, Installing, Interrupted, Complete, Remove }
    static Color Hex(string rgb){ return ColorTranslator.FromHtml("#"+rgb); }
    static readonly Color Ink=Hex("182126"), Muted=Hex("5B696F"), Line=Hex("DEDBD3"),
        Paper=Hex("F8F7F3"), Rail=Hex("131E2A"), Soft=Hex("ADBDCF"), Orange=Hex("C33B1A"),
        Accent=Hex("B53516"), Wash=Hex("FCEAE3"), Green=Hex("116E56"), Mint=Hex("78E2BF"),
        Success=Hex("E1F3EB"), Amber=Hex("93510A"), Warn=Hex("F7EAD9");
    static readonly string[] Steps={"Welcome","Install options","Installation","Finish"};
    static readonly string[] Tasks={"Prepare installation folder","Copy application files","Apply shortcut preferences"};
    readonly bool remove,upgrade;
    readonly int parent;
    readonly TextBox pathBox=new TextBox();
    readonly Choice menu=new Choice("Add a Start menu shortcut"), desktop=new Choice("Create a desktop shortcut"),
        launch=new Choice("Launch Branchline when setup closes");
    readonly Command next=new Command(), back=new Command(), cancel=new Command(),
        browse=new Command(), close=new Command();
    Page page;
    int percent;
    Exception error;
    bool cancelRequested, running;
    Point dragStart;
    bool dragging;

    // Layout and artwork share an 800 x 544 logical coordinate system.
    float scale=1;
    Font pathFont;
    int Px(int value){return (int)Math.Round(value*scale);}
    Rectangle Area(int x,int y,int w,int h){
        return Rectangle.FromLTRB(Px(x),Px(y),Px(x+w),Px(y+h));
    }
    [DllImport("user32.dll")]
    static extern uint GetDpiForWindow(IntPtr window);
    protected override void OnLoad(EventArgs e){
        float dpi;
        try{dpi=GetDpiForWindow(Handle);}
        catch(EntryPointNotFoundException){using(var g=CreateGraphics())dpi=g.DpiX;}
        var area=Screen.FromHandle(Handle).WorkingArea;
        ApplyScale(Fit(dpi,area));
        if(StartPosition==FormStartPosition.CenterScreen)
            Location=new Point(area.Left+(area.Width-Width)/2,area.Top+(area.Height-Height)/2);
        base.OnLoad(e);
    }
    static float Fit(float dpi,Rectangle area){
        return Math.Min(dpi/96f,Math.Min(area.Width/800f,area.Height/544f));
    }
    protected override void WndProc(ref Message m){
        const int WM_DPICHANGED=0x02E0;
        if(m.Msg==WM_DPICHANGED&&IsHandleCreated&&close.Parent==this){
            var origin=new Point(Marshal.ReadInt32(m.LParam),Marshal.ReadInt32(m.LParam,4));
            var suggested=Rectangle.FromLTRB(origin.X,origin.Y,Marshal.ReadInt32(m.LParam,8),Marshal.ReadInt32(m.LParam,12));
            var area=Screen.FromRectangle(suggested).WorkingArea;
            ApplyScale(Fit(m.WParam.ToInt32()&0xffff,area));
            Location=new Point(Math.Max(area.Left,Math.Min(origin.X,area.Right-Width)),
                Math.Max(area.Top,Math.Min(origin.Y,area.Bottom-Height)));
            if(dragging)dragStart=PointToClient(MousePosition);
            return;
        }
        base.WndProc(ref m);
    }
    void ApplyScale(float value){
        SuspendLayout();
        scale=value;
        ClientSize=new Size(Px(800),Px(544));
        var old=pathFont;
        pathFont=new Font("Consolas",12*scale,FontStyle.Regular,GraphicsUnit.Pixel);
        pathBox.Font=pathFont;
        if(old!=null)old.Dispose();
        pathBox.Bounds=Area(311,228,upgrade?440:354,18);
        menu.Bounds=Area(275,320,480,26);
        desktop.Bounds=Area(275,347,480,26);
        launch.Bounds=Area(275,276,480,26);
        browse.Bounds=Area(684,214,81,42);
        close.Bounds=Area(751,2,42,40);
        LayoutFooter();
        ResumeLayout();
        Invalidate(true);
    }

    static void Box(Graphics g, Color color,int x,int y,int w,int h,int r,Color? border=null){
        if(w<=0)return;
        int d=Math.Min(r*2,Math.Min(w,h));
        using(var p=new GraphicsPath())
        using(var fill=new SolidBrush(color)){
            p.AddArc(x,y,d,d,180,90);
            p.AddArc(x+w-d,y,d,d,270,90);
            p.AddArc(x+w-d,y+h-d,d,d,0,90);
            p.AddArc(x,y+h-d,d,d,90,90);
            p.CloseFigure();
            g.FillPath(fill,p);
            if(border.HasValue)using(var pen=new Pen(border.Value))g.DrawPath(pen,p);
        }
    }
    static void Write(Graphics g,string text,int x,int y,int w,int h,float size,Color color,
        bool bold=false,bool mono=false,HorizontalAlignment align=HorizontalAlignment.Left,bool wrap=false){
        g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        using(var font=new Font(mono?"Consolas":"Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel))
        using(var brush=new SolidBrush(color))
        using(var format=new StringFormat(StringFormat.GenericTypographic)){
            format.Trimming=StringTrimming.EllipsisCharacter;
            format.FormatFlags=wrap?StringFormatFlags.LineLimit:StringFormatFlags.NoWrap;
            format.LineAlignment=wrap?StringAlignment.Near:StringAlignment.Center;
            if(align==HorizontalAlignment.Right)format.Alignment=StringAlignment.Far;
            if(align==HorizontalAlignment.Center)format.Alignment=StringAlignment.Center;
            g.DrawString(text,font,brush,new RectangleF(x,y,w,h),format);
        }
    }
    static void Tick(Graphics g,Color color,int x,int y){
        using(var p=new Pen(color,1.6f))g.DrawLines(p,new[]{new Point(x-5,y),new Point(x-2,y+3),new Point(x+5,y-4)});
    }
    sealed class Command:Button {
        public bool Primary, Plain;
        public Command(){FlatStyle=FlatStyle.Flat;Cursor=Cursors.Hand;DoubleBuffered=true;}
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;
            g.Clear(BackColor);
            float zoom=((Setup)Parent).scale;
            g.ScaleTransform(zoom,zoom);
            g.SmoothingMode=SmoothingMode.AntiAlias;
            bool hover=Enabled&&ClientRectangle.Contains(PointToClient(MousePosition));
            Color fill=Plain?(hover?Line:Paper):Primary?(hover?Accent:Orange):(hover?Wash:Color.White);
            int w=(int)Math.Round(Width/zoom),h=(int)Math.Round(Height/zoom);
            Box(g,fill,1,1,w-3,h-3,7,Plain||Primary?fill:Line);
            Write(g,Text,0,0,w,h,Plain?20:13,!Enabled?Muted:Primary?Color.White:Plain?Muted:Ink,!Plain,false,HorizontalAlignment.Center);
            g.ResetTransform();
            if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,new Rectangle(4,4,Width-8,Height-8),Primary?Color.White:Ink,fill);
        }
    }
    sealed class Choice:CheckBox {
        public Choice(string label){Text=label;Cursor=Cursors.Hand;DoubleBuffered=true;}
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;
            g.Clear(BackColor);
            float zoom=((Setup)Parent).scale;
            g.ScaleTransform(zoom,zoom);
            g.SmoothingMode=SmoothingMode.AntiAlias;
            Box(g,Checked?Orange:Color.White,1,5,16,16,4,Checked?Orange:Muted);
            if(Checked)Tick(g,Color.White,9,13);
            Write(g,Text,27,0,(int)(Width/zoom)-27,26,14,Ink);
            g.ResetTransform();
            if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,ClientRectangle);
        }
    }
    Setup(bool uninstall,int pid){
        parent=pid;
        remove=uninstall;
        upgrade=InstalledFolder()!=null||pid!=0;
        Text=remove?"Remove Branchline":"Branchline Setup";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode=AutoScaleMode.None;
        Disposed+=delegate{if(pathFont!=null)pathFont.Dispose();};
        BackColor=Color.White;
        DoubleBuffered=true;
        FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.CenterScreen;
        MaximizeBox=false;
        pathBox.Text=Root;
        pathBox.ReadOnly=upgrade;
        pathBox.BackColor=Paper;
        pathBox.ForeColor=Ink;
        pathBox.BorderStyle=BorderStyle.None;
        pathBox.AccessibleName="Install location";
        menu.Checked=!upgrade||OwnedLink(Start);
        desktop.Checked=OwnedLink(Desktop);
        launch.Checked=true;
        browse.Text="Browse…";
        browse.Click+=delegate{
            using(var picker=new FolderBrowserDialog()){
                picker.Description="Choose a location for the Branchline folder";
                if(Directory.Exists(pathBox.Text))picker.SelectedPath=pathBox.Text;
                if(picker.ShowDialog(this)!=DialogResult.OK)return;
                string dir=picker.SelectedPath;
                pathBox.Text=String.Equals(Path.GetFileName(dir),"Branchline",StringComparison.OrdinalIgnoreCase)?dir:Path.Combine(dir,"Branchline");
                pathBox.SelectionStart=pathBox.TextLength;
                pathBox.ScrollToCaret();
            }
        };
        next.Primary=true;
        close.Plain=true;
        close.BackColor=Paper;
        close.Text="×";
        close.AccessibleName="Close";
        Controls.AddRange(new Control[]{pathBox,browse,menu,desktop,launch,back,next,cancel,close});
        next.Click+=delegate{
            if(page==Page.Welcome)ShowPage(Page.Options);
            else if(page==Page.Complete)Close();
            else Run();
        };
        back.Click+=delegate{ShowPage(page==Page.Interrupted?Page.Options:Page.Welcome);};
        close.Click+=delegate{Close();};
        cancel.Click+=delegate{Close();};
        FormClosing+=delegate(object sender,FormClosingEventArgs e){
            if(running){
                e.Cancel=true;
                if(!remove&&percent<81){
                    cancelRequested=true;
                    cancel.Enabled=false;
                    cancel.Text="Stopping…";
                }
            }else if(page==Page.Complete&&!remove&&launch.Checked){
                try{Process.Start(Exe);}
                catch(Exception ex){MessageBox.Show(this,ex.Message,"Unable to launch Branchline");}
            }
        };
        MouseDown+=delegate(object sender,MouseEventArgs e){
            if(e.Y<Px(44)&&e.Button==MouseButtons.Left){dragging=true;dragStart=e.Location;Capture=true;}
        };
        MouseMove+=delegate(object sender,MouseEventArgs e){
            if(dragging)Location=new Point(Left+e.X-dragStart.X,Top+e.Y-dragStart.Y);
        };
        MouseUp+=delegate{dragging=false;Capture=false;};
        ApplyScale(1);
        ShowPage(remove?Page.Remove:parent!=0?Page.Installing:Page.Welcome);
        if(pid!=0)Shown+=delegate{BeginInvoke(new Action(Run));};
    }
    void ShowPage(Page p){
        page=p;
        SuspendLayout();
        bool options=p==Page.Options, failed=p==Page.Interrupted, done=p==Page.Complete;
        pathBox.Visible=menu.Visible=desktop.Visible=options;
        browse.Visible=options&&!upgrade;
        launch.Visible=done&&!remove;
        next.Visible=p!=Page.Installing;
        back.Visible=options||(failed&&!remove&&!upgrade);
        cancel.Visible=!done;
        cancel.Enabled=close.Enabled=!running||(!remove&&percent<81);
        next.Text=done?(remove?"Done":"Finish"):failed?"Retry":remove?"Remove":options?(upgrade?"Update  →":"Install  →"):"Next  →";
        back.Text=failed?"Change folder":"Back";
        cancel.Text=failed?"Close":"Cancel";
        LayoutFooter();
        AcceptButton=p==Page.Installing?null:next;
        CancelButton=done?null:cancel;
        ResumeLayout();
        if(p!=Page.Installing)next.Focus();
        Refresh();
    }
    void LayoutFooter(){
        var p=page;
        bool options=p==Page.Options, failed=p==Page.Interrupted, done=p==Page.Complete;
        int x=777;
        foreach(var b in new[]{next,back,cancel}){
            if((b==next&&p==Page.Installing)||(b==back&&!options&&!(failed&&!remove&&!upgrade))||(b==cancel&&done))continue;
            int width=b==back?(failed?122:61):b==cancel?75:options||remove?92:82;
            x-=width;
            b.Bounds=Area(x,491,width,39);
            b.BackColor=Paper;
            x-=6;
        }
    }
    void Report(int value){
        Invoke(new Action(delegate{
            percent=value;
            if(value>=81)close.Enabled=cancel.Enabled=false;
            Invalidate(Area(270,180,500,210));
            Update();
        }));
        if(cancelRequested)throw new OperationCanceledException();
    }
    async void Run(){
        if(running)return;
        running=true;cancelRequested=false;percent=0;
        bool start=menu.Checked, shortcut=desktop.Checked;
        ShowPage(Page.Installing);
        try{
            Root=Destination(pathBox.Text);
            await Task.Run(delegate{
                if(parent!=0)WaitForExit(parent);
                if(remove)Remove();else Install(start,shortcut,Report);
            });
        }catch(OperationCanceledException){
            running=false;
            ShowPage(Page.Options);
            return;
        }catch(Exception ex){
            running=false;
            error=ex;
            ShowPage(Page.Interrupted);
            return;
        }
        running=false;
        ShowPage(Page.Complete);
        if(parent!=0)Close();
    }

    static void Branch(Graphics g,int x,int y,Color color){
        using(var pen=new Pen(color,1.6f)){
            g.DrawLine(pen,x,y,x,y+14);
            g.DrawLine(pen,x,y+8,x+6,y+8);
            g.DrawArc(pen,x+2,y,8,8,0,90);
            g.DrawLine(pen,x+10,y,x+10,y+4);
        }
    }
    static void RailGraph(Graphics g){
        using(var brush=new SolidBrush(Hex("334055")))
            for(int y=357;y<440;y+=8)for(int x=21;x<220;x+=8)g.FillEllipse(brush,x,y,1.3f,1.3f);
        using(var fill=new SolidBrush(Rail))
        foreach(var row in new[]{0,-1,1,2}){
            int y=row==0?395:row<0?375:row==1?416:385;
            int x=row==0?31:row<0?61:row==1?96:136;
            int end=row==0?207:row<0?159:188;
            using(var pen=new Pen(row==0?Mint:row<0?Hex("BCA4FF"):row==1?Hex("FFBE63"):Hex("FF9877"),1)){
                int first=x;
                if(row!=0){
                    first+=row==2?14:22;
                    g.DrawBezier(pen,x,395,x+11,395,first-10,y,first,y);
                }
                g.DrawLine(pen,first,y,end,y);
                int count=row==0?12:row<0?5:row==1?4:3;
                for(int i=0;i<=count;i++){
                    int px=first+(end-first)*i/count;
                    g.FillEllipse(fill,px-1.6f,y-1.6f,3.2f,3.2f);
                    g.DrawEllipse(pen,px-1.6f,y-1.6f,3.2f,3.2f);
                }
            }
        }
    }
    static void Fill(Graphics g,Color color,int x,int y,int w,int h){
        using(var b=new SolidBrush(color))g.FillRectangle(b,x,y,w,h);
    }
    void Chrome(Graphics g){
        Fill(g,Paper,0,0,800,44);
        for(int i=0;i<4;i++)Fill(g,Muted,22+i%2*7,17+i/2*7,5,5);
        Write(g,Text,43,0,300,44,12,Ink,true);
        Fill(g,Rail,0,44,240,432);
        Box(g,Orange,20,71,32,32,8);
        Branch(g,31,80,Color.White);
        Write(g,"Branchline",62,66,165,24,18,Color.White,true);
        Write(g,"WINDOWS SETUP",62,90,155,17,10,Soft,false,true);
        int step=page==Page.Welcome?1:page==Page.Options?2:page==Page.Complete?4:3;
        for(int i=1;i<=4;i++){
            int y=167+(i-1)*42;
            bool active=step==i,passed=i<step;
            if(active)Box(g,Hex("472D28"),20,y-18,200,37,7);
            Box(g,passed?Hex("204138"):active?Hex("823D2D"):Hex("1D2A39"),28,y-12,24,24,6);
            if(passed)Tick(g,Mint,40,y);
            else Write(g,"0"+i,28,y-12,24,24,11,active?Color.White:Soft,false,true,HorizontalAlignment.Center);
            Write(g,remove&&i==3?"Removal":Steps[i-1],61,y-14,155,28,13,active?Color.White:Soft,active);
        }
        RailGraph(g);
        Write(g,"REPOSITORY WORKSPACE",20,442,200,20,10,Soft,false,true);
        Fill(g,Paper,0,476,800,68);
        Fill(g,Line,0,476,800,1);
        Write(g,"STEP "+step+" OF 4",20,476,200,68,11,Muted,false,true);
    }
    static void Header(Graphics g,string id,string title,string description){
        Write(g,id,276,73,490,20,11,Accent,false,true);
        Write(g,title,275,94,505,50,36,Ink,true);
        Write(g,description,276,148,488,43,15,Muted,false,false,HorizontalAlignment.Left,true);
    }
    static void Welcome(Graphics g){
        Header(g,"01 / WELCOME","Set up Branchline","Install the desktop workspace for exploring Git history and planning branch work before it begins.");
        Box(g,Wash,276,210,38,38,8);
        using(var pen=new Pen(Accent,1.5f))
            g.DrawLines(pen,new[]{new Point(286,229),new Point(290,229),new Point(293,224),new Point(296,234),new Point(299,229),new Point(304,229)});
        Box(g,Wash,276,262,38,38,8);
        Branch(g,290,275,Accent);
        Write(g,"See what’s happening",326,209,436,21,14,Ink,true);
        Write(g,"Explore commits, branches, and recent repository activity.",326,230,436,19,13,Muted);
        Write(g,"Plan what’s next",326,261,436,21,14,Ink,true);
        Write(g,"Sketch branches without changing the live repository.",326,282,436,19,13,Muted);
        Box(g,Wash,276,322,488,37,7);
        using(var pen=new Pen(Accent))g.DrawEllipse(pen,289,334,13,13);
        Write(g,"i",289,331,14,18,12,Accent,true,false,HorizontalAlignment.Center);
        Write(g,"You can connect GitHub or open a local repository after setup.",310,322,450,37,13,Accent);
    }
    void Options(Graphics g){
        Header(g,"02 / PREFERENCES","Installation options","Choose where Branchline is installed and which shortcuts to create.");
        Write(g,"Install location",276,188,480,22,14,Ink,true);
        Box(g,Paper,276,215,upgrade?488:401,40,7,Line);
        using(var pen=new Pen(Muted,1.2f))
            g.DrawPolygon(pen,new[]{new Point(289,231),new Point(294,231),new Point(296,233),new Point(301,233),new Point(301,240),new Point(289,240)});
        Write(g,upgrade?"Updates keep the current folder. To move, uninstall and run setup again.":"Installs for your Windows account only.",276,259,492,22,13,Muted);
        Write(g,"Shortcuts",276,295,480,22,14,Ink,true);
    }
    void ProgressPage(Graphics g){
        Header(g,"03 / INSTALLATION",remove?"Removing Branchline":upgrade?"Updating Branchline":"Installing Branchline",
            remove?"Removing application files and shortcuts…":"Keep this window open while setup copies the app to your computer.");
        if(remove)return;
        int current=percent<10?0:percent<90?1:2;
        Box(g,Paper,276,190,488,64,9,Line);
        Write(g,new[]{"Preparing installation folder","Copying application files","Applying shortcut preferences"}[current],291,203,411,22,14,Ink,true);
        Write(g,percent+"%",703,203,46,22,12,Accent,false,true,HorizontalAlignment.Right);
        Box(g,Hex("EADDD7"),291,231,458,8,4);
        Box(g,Orange,291,231,458*percent/100,8,4);
        for(int i=0;i<3;i++){
            int y=288+i*34;
            bool past=i<current,active=i==current;
            Color color=past?Green:active?Accent:Muted;
            Box(g,past?Success:active?Wash:Paper,276,y-12,25,25,7);
            if(past)Tick(g,color,288,y);
            else using(var pen=new Pen(color,1.2f)){
                if(active){
                    g.DrawEllipse(pen,282,y-6,12,12);
                    g.DrawLines(pen,new[]{new Point(288,y-4),new Point(288,y),new Point(291,y+2)});
                }else g.DrawLine(pen,285,y,292,y);
            }
            Write(g,i==2&&(menu.Checked||desktop.Checked)?"Create selected shortcuts":Tasks[i],309,y-12,326,25,13,Ink);
            Write(g,past?"DONE":active?"IN PROGRESS":"PENDING",643,y-12,121,25,11,color,false,true,HorizontalAlignment.Right);
        }
    }
    void Interrupted(Graphics g){
        bool denied=error is UnauthorizedAccessException;
        Header(g,"03 / INSTALLATION",remove?"Removal interrupted":"Installation interrupted",
            denied?"Windows couldn’t write to the selected folder.":"Setup couldn’t finish. Check the details below and try again.");
        Box(g,Warn,276,190,488,98,9);
        Box(g,Hex("F3DFC2"),290,220,38,38,8);
        using(var pen=new Pen(Amber,1.4f))g.DrawPolygon(pen,new[]{new Point(309,231),new Point(300,246),new Point(318,246)});
        Write(g,"!",301,231,16,17,12,Amber,true,false,HorizontalAlignment.Center);
        Write(g,denied?"Folder access denied":"Setup needs attention",340,201,409,22,15,Amber,true);
        Write(g,denied?"Choose a folder you can write to, or update the folder permissions and retry.":error.Message,340,228,409,55,13,Amber,false,false,HorizontalAlignment.Left,true);
        Write(g,"Your existing Git repositories haven’t been changed.",276,303,489,22,13,Muted);
    }
    void Complete(Graphics g){
        Header(g,"04 / COMPLETE",remove?"Branchline removed":"Branchline is ready",remove?"Your repositories and workspace have been preserved.":"Setup is complete. Open Branchline to choose a repository.");
        Box(g,Paper,276,190,488,68,9,Line);
        Box(g,Success,291,205,38,38,8);
        Tick(g,Green,310,224);
        Write(g,remove?"Successfully removed":"Successfully installed",341,202,410,22,14,Ink,true);
        Write(g,remove?"You can close this window.":menu.Checked?"You can also open Branchline from the Start menu.":"Open Branchline.exe in the installation folder.",341,224,410,20,13,Muted);
    }
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        var g=e.Graphics;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        g.ScaleTransform(scale,scale);
        Chrome(g);
        switch(page){
            case Page.Welcome: Welcome(g);break;
            case Page.Options: Options(g);break;
            case Page.Installing: ProgressPage(g);break;
            case Page.Interrupted: Interrupted(g);break;
            case Page.Complete: Complete(g);break;
            case Page.Remove:
                Header(g,"03 / REMOVAL","Remove Branchline?","Remove the app and its shortcuts. Your repositories, plans and workspace will stay on this computer.");
                Write(g,Root,276,204,480,66,13,Muted,false,true,HorizontalAlignment.Left,true);
                break;
        }
    }

#if SANDBOX
    void CapturePage(){
        float original=scale;
        foreach(int zoom in new[]{100,125,150,200}){
            ApplyScale(zoom/100f);
            Refresh();
            Require(Width==8*zoom&&Height==544*zoom/100,"Incorrect wizard dimensions");
            using(var image=new Bitmap(Width,Height)){
                DrawToBitmap(image,new Rectangle(Point.Empty,Size));
                foreach(Control c in Controls){
                    if(!c.Visible)continue;
                    Require(ClientRectangle.Contains(c.Bounds),"Control outside wizard: "+c.Text);
                    if(c is Command)Require(image.GetPixel(c.Left,c.Top).ToArgb()==c.BackColor.ToArgb(),"Incorrect button background: "+c.Text);
                }
                string suffix=zoom==100?"":"-"+zoom;
                image.Save(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"setup-"+page+suffix+".png"));
            }
        }
        ApplyScale(original);
    }
    static void Require(bool ok,string message){
        if(!ok)throw new Exception(message);
    }
    static int ExerciseWizard(){
        string custom=Destination(DefaultRoot+" custom path");
        if(InstalledFolder()==custom){
            Root=custom;
            Remove();
            Root=DefaultRoot;
        }
        Control.CheckForIllegalCrossThreadCalls=true;
        using(var ui=new Setup(false,0)){
            ui.StartPosition=FormStartPosition.Manual;
            ui.Location=new Point(-10000,-10000);
            ui.ShowInTaskbar=false;
            ui.Shown+=delegate{ui.BeginInvoke(new Action(delegate{
                ExercisePages(ui,custom);
                ui.Close();
            }));};
            Application.Run(ui);
        }
        Root=InstalledFolder();
        Require(Root==custom&&OwnedLink(Start)&&OwnedLink(Desktop),"Incorrect shortcut location");
        File.WriteAllText(Path.Combine(Root,"keep.txt"),"unrelated");
        Install(false,false,delegate{});
        Require(!File.Exists(Start)&&!File.Exists(Desktop),"Optional shortcuts not removed");
        Install(true,false,delegate{});
        using(var key=Registry.CurrentUser.OpenSubKey(Registration)){
            Require(key!=null&&(string)key.GetValue("DisplayVersion")==VersionText&&OwnedLink(Start)&&!File.Exists(Desktop),"Update failed");
        }
        Require(File.Exists(Exe)&&File.Exists(Uninstaller),"Missing payload");
        Remove();
        Require(!File.Exists(Exe)&&!File.Exists(Start)&&File.Exists(Path.Combine(Root,"keep.txt")),"Removal failed");
        File.Delete(Path.Combine(Root,"keep.txt"));
        Directory.Delete(Root);
        Console.WriteLine("Wizard, cancellation, folder recovery, shortcuts, upgrade and uninstall passed.");
        return 0;
    }
    static void ExercisePages(Setup ui,string custom){
        ui.CapturePage();
        ui.next.PerformClick();
        Require(ui.page==Page.Options&&ui.menu.Checked&&!ui.desktop.Checked,"Unexpected install defaults");
        ui.pathBox.Text=@"C:\Users\Alex\AppData\Local\Programs\Branchline";
        ui.CapturePage();
        ui.pathBox.Text=custom;
        ui.desktop.Checked=true;
        ui.back.PerformClick();
        ui.next.PerformClick();
        Require(ui.pathBox.Text==custom&&ui.desktop.Checked,"Back lost preferences");
        ui.percent=68;
        ui.ShowPage(Page.Installing);
        ui.CapturePage();
        ui.error=new UnauthorizedAccessException();
        ui.ShowPage(Page.Interrupted);
        ui.CapturePage();
        ui.back.PerformClick();
        Require(ui.page==Page.Options,"Change folder failed");
        ui.pathBox.Text="invalid";
        ui.next.PerformClick();
        Require(ui.page==Page.Interrupted,"Invalid path accepted");
        ui.back.PerformClick();
        ui.pathBox.Text=custom;
        Root=custom;
        try{
            Install(true,true,delegate(int value){if(value>10)throw new OperationCanceledException();});
            throw new Exception("Cancellation ignored");
        }catch(OperationCanceledException){
            Require(!File.Exists(Exe)&&InstalledFolder()==null,"Canceled installation left a live app");
        }
        File.WriteAllText(Path.Combine(custom,"occupied.txt"),"existing");
        ui.next.PerformClick();
        ui.WaitForSetup();
        Require(ui.page==Page.Interrupted&&File.Exists(Path.Combine(custom,"occupied.txt")),"Occupied folder accepted");
        File.Delete(Path.Combine(custom,"occupied.txt"));
        ui.next.PerformClick();
        ui.WaitForSetup();
        Require(ui.page==Page.Complete&&ui.launch.Checked,"Install failed: "+ui.error);
        ui.CapturePage();
        ui.launch.Checked=false;
        Require(ui.next.Text=="Finish"&&!ui.cancel.Visible,"Finish controls missing");
    }
    void WaitForSetup(){
        var timer=Stopwatch.StartNew();
        while(running&&timer.ElapsedMilliseconds<30000){
            Application.DoEvents();
            System.Threading.Thread.Sleep(1);
        }
        Require(!running,"Setup timed out");
    }
#endif
}
