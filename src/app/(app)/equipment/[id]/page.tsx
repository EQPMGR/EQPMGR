
'use client'
import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Bike,
  ChevronLeft,
  Footprints,
  Puzzle,
  Shield,
  Pencil,
  Trash2,
  Loader2,
  Zap,
  Wrench,
  PlusCircle,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { getDb } from '@/backend';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { ComponentStatusList } from '@/components/component-status-list';
import { MaintenanceLog } from '@/components/maintenance-log';
import { LogRideForm } from '@/components/log-ride-form';
import { UploadRideFiles } from '@/components/upload-ride-files';
import { MaintenanceSchedule } from '@/components/maintenance-schedule';
import type { Equipment, MaintenanceLog as MaintenanceLogType, Component, MasterComponent, UserComponent } from '@/lib/types';
import { AccessoriesIcon } from '@/components/icons/accessories-icon';
import { WheelsetIcon } from '@/components/icons/wheelset-icon';
import { RimBrakeIcon } from '@/components/icons/rim-brake-icon';
import { FramesetIcon } from '@/components/icons/frameset-icon';
import { FitInfoIcon } from '@/components/icons/fit-info-icon';
import { DrivetrainIcon } from '@/components/icons/drivetrain-icon';
import { DiscBrakeIcon } from '@/components/icons/disc-brake-icon';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { EditEquipmentDialog, type UpdateEquipmentData } from '@/components/edit-equipment-dialog';
import { toDate, toNullableDate, formatDate } from '@/lib/date-utils';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { BikeFitDialog } from '@/components/bike-fit-dialog';
import { EBIKE_TYPES } from '@/lib/constants';
import { CockpitIcon } from '@/components/icons/cockpit-icon';
import { AddWheelsetDialog } from '@/components/add-wheelset-dialog';
import { InsuranceQuoteButton } from '@/components/insurance-quote-button';
import { IncompleteBikeNotice } from '@/components/incomplete-bike-notice';
import { TransferBikeDialog } from '@/components/transfer-bike-dialog';
import { applyFrameSizeAction } from './actions';

function ComponentIcon({ componentName, className }: { componentName: string, className?: string }) {
    const name = componentName.toLowerCase();
    
    if (name.includes('accessories')) {
        return <AccessoriesIcon className={className} />;
    }
    if (name.includes('frame')) {
        return <FramesetIcon className={className} />;
    }
    if (name.includes('disc brake')) {
        return <DiscBrakeIcon className={className} />;
    }
    if (name.includes('rim brake')) {
        return <RimBrakeIcon className={className} />;
    }
    if (name.includes('brake')) {
        return <DiscBrakeIcon className={className} />;
    }
    if (name.includes('wheel')) {
        return <WheelsetIcon className={className} />;
    }
    if (name.includes('cockpit')) {
        return <CockpitIcon className={className} />;
    }
    if (name.includes('drivetrain')) {
      return <DrivetrainIcon className={className} />;
    }
    if (name.includes('e-bike')) {
      return <Zap className={className} />;
    }
    // Default icon
    return <Puzzle className={className} />;
}

export default function EquipmentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const [equipment, setEquipment] = useState<Equipment | undefined>();
  const [allEquipment, setAllEquipment] = useState<Equipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);

  // silent: refresh in the background without the full-page spinner, so cards
  // on the page (e.g. ride upload results) keep what they're showing.
  const fetchEquipment = useCallback(async (uid: string, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setIsLoading(true);
    try {
      const database = await getDb();

      // Fetch all equipment to pass to dialogs
      const allEquipmentSnapshot = await database.getDocs<Equipment>(
        'equipment',
        { type: 'where', field: 'userId', op: '==', value: uid }
      );

      const allEq = allEquipmentSnapshot.docs.map(doc => ({id: doc.id, ...doc.data}) as Equipment);
      setAllEquipment(allEq);

      // Fetch the specific equipment for this page
      const equipmentId = params.id as string;
      const equipmentDocSnap = await database.getDoc<Equipment>('equipment', equipmentId);

      if (equipmentDocSnap.exists) {
        const equipmentData = equipmentDocSnap.data;
        if (!equipmentData) {
          toast({ variant: 'destructive', title: 'Not Found', description: 'Could not load equipment details.' });
          setEquipment(undefined);
          return;
        }

        const equipmentDataDefined = equipmentData as Equipment;

        // Fetch components for this equipment
        const componentsSnapshot = await database.getDocs<UserComponent>(
          'components',
          { type: 'where', field: 'equipmentId', op: '==', value: equipmentId }
        );
        const userComponents: UserComponent[] = componentsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data } as UserComponent));

        const masterComponentIds = [...new Set(userComponents.map(c => c.masterComponentId).filter(Boolean))];

        const masterComponentsMap = new Map<string, MasterComponent>();
        if (masterComponentIds.length > 0) {
             for (let i = 0; i < masterComponentIds.length; i += 30) {
                const batchIds = masterComponentIds.slice(i, i + 30);
                if (batchIds.length > 0) {
                    const querySnapshot = await database.getDocs<MasterComponent>(
                      'masterComponents',
                      { type: 'where', field: 'id', op: 'in', value: batchIds }
                    );
                    querySnapshot.docs.forEach(doc => {
                        masterComponentsMap.set(doc.id, { id: doc.id, ...doc.data } as MasterComponent);
                    });
                }
            }
        }

        const combinedComponents = userComponents.reduce<Component[]>((acc, userComp) => {
            const masterComp = masterComponentsMap.get(userComp.masterComponentId);
            if (!masterComp) {
                console.warn(`Master component with ID ${userComp.masterComponentId} not found.`);
                return acc;
            }
            acc.push({
                ...masterComp,
                ...userComp,
                userComponentId: userComp.id,
                purchaseDate: toDate(userComp.purchaseDate),
                lastServiceDate: toNullableDate(userComp.lastServiceDate),
            });
            return acc;
        }, []);

        setEquipment({
            ...equipmentDataDefined,
            id: equipmentId,
            purchaseDate: toDate(equipmentDataDefined.purchaseDate),
            components: combinedComponents,
            maintenanceLog: (equipmentDataDefined.maintenanceLog || []).map((l: any) => ({
                ...l,
                date: toDate(l.date),
            })),
        } as Equipment);
      } else {
        toast({ variant: "destructive", title: "Not Found", description: "Could not find the requested equipment." });
        setEquipment(undefined);
      }
    } catch (error) {
      console.error("Error fetching equipment details: ", error);
      toast({ variant: 'destructive', title: "Couldn't load details", description: 'Please refresh the page and try again.' });
    } finally {
      setIsLoading(false);
    }
  }, [toast, params.id]);
  
  useEffect(() => {
    if (user && params.id) {
        fetchEquipment(user.uid);
    } else if (!authLoading) {
        setIsLoading(false);
    }
  }, [user, params.id, authLoading, fetchEquipment]);
  
  const handleUpdateEquipment = async (data: Partial<Equipment>) => {
    if (!user || !equipment) {
      toast({ variant: 'destructive', title: "Couldn't save changes", description: 'Please try again.' });
      return;
    }

    const database = await getDb();
    await database.updateDoc('equipment', equipment.id, data);

    // A new frame size: parts that change with it (crank, bar, stem, seatpost) follow.
    if (data.frameSize !== undefined && data.frameSize !== equipment.frameSize) {
      try {
        const { changed } = await applyFrameSizeAction({ idToken: await user.getIdToken(), equipmentId: equipment.id });
        if (changed) toast({ title: 'Parts updated', description: `${changed} part${changed === 1 ? '' : 's'} now match frame size ${data.frameSize}.` });
      } catch (error) {
        console.error('Could not apply the frame size to parts:', error);
      }
    }

    // After successful update, re-fetch the data to ensure UI is in sync
    await fetchEquipment(user.uid);
  };

  const handleDeleteEquipment = async () => {
    if (!user || !equipment) {
      toast({ variant: 'destructive', title: "Couldn't delete", description: 'Please try again.' });
      return;
    }

    setIsDeleting(true);

    try {
      const database = await getDb();

      const componentsSnap = await database.getDocs(
        'components',
        { type: 'where', field: 'equipmentId', op: '==', value: equipment.id }
      );

      for (const componentDoc of componentsSnap.docs) {
        await database.deleteDoc('components', componentDoc.id);
      }

      await database.deleteDoc('equipment', equipment.id);

      toast({
        title: "Success!",
        description: "Equipment has been deleted."
      });

      router.push('/equipment');
      router.refresh();
    } catch (error) {
      console.error("Error deleting equipment: ", error);
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: "An error occurred while deleting the equipment."
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddLog = async (newLog: Omit<MaintenanceLogType, 'id'>) => {
    if (!user || !equipment) return;
    const logWithId = { ...newLog, id: crypto.randomUUID() };
    const updatedLog = [...equipment.maintenanceLog, logWithId];

    const database = await getDb();
    await database.updateDoc('equipment', equipment.id, {
      maintenanceLog: updatedLog.map(l => ({ ...l, date: toDate(l.date) })),
    });

    setEquipment(prev => prev ? ({ ...prev, maintenanceLog: updatedLog.map(l => ({ ...l, date: toDate(l.date) })) }) : undefined);
  }

  const systemsToDisplay = useMemo(() => {
    const baseSystems = [
        'Drivetrain', 'Brakes', 'Frameset', 
        'Wheelset', 'Cockpit', 'Accessories'
    ];
    if (equipment && EBIKE_TYPES.includes(equipment.type as any)) {
        return [...baseSystems, 'E-Bike'];
    }
    return baseSystems;
  }, [equipment]);

  const associatedShoes = useMemo(() => {
    if (!equipment || equipment.type === 'Cycling Shoes') return [];
    return allEquipment.filter(e => 
      e.type === 'Cycling Shoes' && 
      e.associatedEquipmentIds?.includes(equipment.id)
    );
  }, [allEquipment, equipment]);

  if (isLoading || authLoading) {
      return <div><Skeleton className="h-96 w-full" /></div>
  }

  if (!equipment) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold">Equipment not found</h1>
          <Button asChild variant="link">
            <Link href="/equipment">Go back to Equipment</Link>
          </Button>
        </div>
      </div>
    );
  }

  const topComponents = [...equipment.components]
    .sort((a, b) => b.wearPercentage - a.wearPercentage)
    .slice(0, 3);

  const Icon = equipment.type.includes('Shoes') ? Footprints : Bike;
  const isShoes = equipment.type === 'Cycling Shoes';
  const allBikes = allEquipment.filter(e => e.type !== 'Cycling Shoes');

  const MainLayout = (
     <>
        <div className="flex items-center gap-2 mb-4">
            <Button variant="outline" size="sm" asChild>
                <Link href="/equipment">
                    <ChevronLeft className="h-4 w-4" />
                    Back
                </Link>
            </Button>
        </div>
        <Card>
            <CardHeader>
            <div className="flex justify-between items-start">
                <div>
                    <CardTitle className="text-2xl font-headline flex items-center gap-2">
                        <Icon className="h-7 w-7" />
                        {equipment.name}
                    </CardTitle>
                    <CardDescription>
                      <span>{equipment.brand} {equipment.model}{isShoes ? ` - ${equipment.size}` : (equipment.frameSize && ` - ${equipment.frameSize}`)}</span>
                      <span className="block">{equipment.type}</span>
                    </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                     <Dialog>
                        <DialogTrigger asChild>
                            <Button variant="outline" size="icon">
                                <Pencil className="h-4 w-4" />
                                <span className="sr-only">Edit Equipment</span>
                            </Button>
                        </DialogTrigger>
                        <EditEquipmentDialog 
                            equipment={equipment} 
                            allBikes={allBikes}
                            onUpdateEquipment={handleUpdateEquipment}
                        />
                    </Dialog>
                    <TransferBikeDialog equipmentId={equipment.id} bikeName={equipment.name} />
                    <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive" size="icon">
                                <Trash2 className="h-4 w-4" />
                                <span className="sr-only">Delete Equipment</span>
                            </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                <AlertDialogDescription>
                                This action cannot be undone. This will permanently delete your
                                equipment and all of its associated data.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={handleDeleteEquipment} disabled={isDeleting}>
                                    {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Delete
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            </div>
            </CardHeader>
            <CardContent>
                <ComponentStatusList components={topComponents} />
            </CardContent>
        </Card>
        <div className="grid gap-4 mt-4 grid-cols-1 sm:grid-cols-2">
            <Card>
                <CardContent className="grid grid-cols-2 text-center pt-6">
                    <div>
                        <p className="text-3xl md:text-4xl font-headline">
                            {equipment.totalDistance.toFixed(2)}
                            <span className="text-lg md:text-xl font-normal text-muted-foreground"> km</span>
                        </p>
                        <p className="text-xs text-muted-foreground">Total Distance</p>
                    </div>
                    <div>
                        <p className="text-3xl md:text-4xl font-headline">
                            {equipment.totalHours.toFixed(2)}
                            <span className="text-lg md:text-xl font-normal text-muted-foreground"> hrs</span>
                        </p>
                        <p className="text-xs text-muted-foreground">Total Time</p>
                    </div>
                </CardContent>
            </Card>
            <Card>
                <CardContent className="grid grid-cols-2 text-center pt-6">
                    <div>
                        <p className="text-xl md:text-2xl font-headline pt-2">
                            {formatDate(equipment.purchaseDate, user?.dateFormat)}
                        </p>
                        <p className="text-xs text-muted-foreground">Purchased</p>
                    </div>
                    <div>
                        <p className="text-xl md:text-2xl font-headline pt-2">
                            ${equipment.purchasePrice?.toLocaleString()}
                        </p>
                        <p className="text-xs text-muted-foreground">Price</p>
                    </div>
                </CardContent>
            </Card>
        </div>
     </>
  )

  if (isShoes) {
      return (
          <div className="grid auto-rows-max items-start gap-4 md:gap-8 lg:col-span-2">
              {MainLayout}
          </div>
      )
  }

  // Default bike layout
  return (
    <>
        <div className="grid items-start gap-4 md:gap-8 lg:grid-cols-3">
          <div className="grid auto-rows-max items-start gap-4 md:gap-8 lg:col-span-2">
            {MainLayout}

            {user && (
              <IncompleteBikeNotice equipmentId={equipment.id} onPartsAdded={() => fetchEquipment(user.uid, { silent: true })} />
            )}

            <Card>
              <CardHeader className='flex-row items-center justify-between'>
                <CardTitle>Systems</CardTitle>
                  {user && (
                    <AddWheelsetDialog equipment={equipment} onSuccess={() => fetchEquipment(user.uid)}>
                        <Button variant="outline" size="sm">
                        <PlusCircle className='mr-2 h-4 w-4' />
                        Add Wheelset
                        </Button>
                    </AddWheelsetDialog>
                  )}
              </CardHeader>
              <CardContent className="p-6 grid grid-cols-2 md:grid-cols-3 gap-4">
                  {systemsToDisplay.map(systemName => (
                    <Link href={`/equipment/${equipment.id}/${systemName.toLowerCase().replace(/\s+/g, '-')}`} key={systemName}>
                        <Card className="hover:bg-muted/50 cursor-pointer transition-colors h-full">
                          <CardContent className="flex flex-col items-center justify-center p-4 sm:p-6 gap-2">
                            <ComponentIcon componentName={systemName} className="h-[40px] w-[40px] text-muted-foreground" />
                            <h4 className="text-sm font-headline font-bold uppercase text-center tracking-wider">{systemName}</h4>
                          </CardContent>
                        </Card>
                    </Link>
                  ))}
              </CardContent>
            </Card>
            
            <MaintenanceLog log={equipment.maintenanceLog} onAddLog={handleAddLog} />
            <UploadRideFiles equipment={equipment} onSuccess={() => fetchEquipment(user!.uid, { silent: true })} />
            <LogRideForm equipment={equipment} onSuccess={() => fetchEquipment(user!.uid)} />
            <MaintenanceSchedule equipment={equipment} />
          </div>
          <div className="grid auto-rows-max items-start gap-4 md:gap-8 lg:col-span-1">
             {associatedShoes.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <Footprints />
                            Associated Shoes
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-2">
                        <ul className="list-disc pl-5 text-sm">
                            {associatedShoes.map(shoe => (
                                <li key={shoe.id}>{shoe.name}</li>
                            ))}
                        </ul>
                    </CardContent>
                </Card>
            )}
            <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                      <Wrench />
                      Service & Support
                  </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2">
                <Button asChild>
                  <Link href="/service-providers?service=repairs">Request Service</Link>
                </Button>
              </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <FitInfoIcon className="h-5 w-5" />
                        Bike Fit
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2">
                   {(() => {
                     // Show what's on file (entered by the rider or their bike fitter).
                     const fit = (equipment.fitData ?? {}) as Record<string, unknown>;
                     const points = Object.entries(fit).filter(([k, v]) => typeof v === 'number' && v > 0 && k !== 'updatedAt').length;
                     // Stored in mm; shown in the unit the fit was entered in.
                     const inches = fit.units === 'imperial';
                     const len = (v: unknown) => (typeof v === 'number' && v > 0
                       ? (inches ? `${Math.round((v / 25.4) * 100) / 100} in` : `${v} mm`)
                       : null);
                     const saddle = len(fit.saddleHeight);
                     const reach = len(fit.saddleToHandlebarReach);
                     return points > 0 ? (
                       <div className="text-sm text-muted-foreground">
                         <p>{points} fit point{points === 1 ? '' : 's'} on file.</p>
                         {saddle && <p>Saddle height: <span className="font-medium text-foreground">{saddle}</span></p>}
                         {reach && <p>Saddle to bar reach: <span className="font-medium text-foreground">{reach}</span></p>}
                       </div>
                     ) : (
                       <p className="text-sm text-muted-foreground">No fit on file yet.</p>
                     );
                   })()}
                   <BikeFitDialog equipment={equipment} onSuccess={() => fetchEquipment(user!.uid)}>
                        <Button>{equipment.fitData && Object.keys(equipment.fitData).length > 0 ? 'View or Edit Fit' : 'Enter Fit Details'}</Button>
                   </BikeFitDialog>
                   <Button asChild variant="secondary">
                    <Link href="/service-providers?service=bike-fitting">Book a Bike Fitting</Link>
                   </Button>
                </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Shield />
                        Protect Your Gear
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2">
                    <InsuranceQuoteButton />
                    <Button asChild variant="secondary">
                        <Link href="https://project529.com/garage" target="_blank" rel="noopener noreferrer">
                            Register with Project 529
                        </Link>
                    </Button>
                </CardContent>
            </Card>
          </div>
        </div>
    </>
  );
}
