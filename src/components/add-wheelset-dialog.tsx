
'use client';
import { friendlyError } from '@/lib/friendly-error';
import { showSignInToast } from '@/components/sign-in-toast';

import { useState, useEffect, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from './ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from './ui/input';
import { Separator } from './ui/separator';
import type { Equipment, MasterComponent } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { getDb } from '@/backend';
import type { IDatabase } from '@/backend/interfaces';
import { fetchAllMasterComponents, type MasterComponentWithOptions } from '@/services/components';
import { findExistingMasterComponent, createComponentSlug } from '@/lib/master-component-utils';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { componentLabel } from '@/lib/component-label';


const componentFieldSchema = z.object({
  type: z.enum(['db', 'manual']),
  masterComponentId: z.string().optional(),
  manualBrand: z.string().optional(),
  manualModel: z.string().optional(),
}).default({ type: 'db' });

const wheelsetFormSchema = z.object({
  nickname: z.string().min(2, { message: 'Nickname is required.' }),
  frontHub: componentFieldSchema,
  rearHub: componentFieldSchema,
  frontRim: componentFieldSchema,
  rearRim: componentFieldSchema,
  frontTire: componentFieldSchema,
  rearTire: componentFieldSchema,
  cassette: componentFieldSchema,
}).refine(data => {
    const isComponentValid = (comp: z.infer<typeof componentFieldSchema>) => {
        return (comp.type === 'db' && comp.masterComponentId) || (comp.type === 'manual' && comp.manualBrand && comp.manualModel);
    };
    return isComponentValid(data.frontHub) && isComponentValid(data.rearHub) && isComponentValid(data.frontRim) && isComponentValid(data.rearRim) && isComponentValid(data.frontTire) && isComponentValid(data.rearTire) && isComponentValid(data.cassette);
}, {
    message: "All wheelset components must be either selected from the database or entered manually.",
    path: ['nickname'], // Add error to a field that is always visible
});


type WheelsetFormValues = z.infer<typeof wheelsetFormSchema>;

interface AddWheelsetDialogProps {
  equipment: Equipment;
  onSuccess: () => void;
  children: React.ReactNode;
}

export function AddWheelsetDialog({
  equipment,
  onSuccess,
  children,
}: AddWheelsetDialogProps) {
  const [open, setOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const { user } = useAuth();
  const { toast } = useToast();
  const [masterComponents, setMasterComponents] = useState<MasterComponentWithOptions[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const form = useForm<WheelsetFormValues>({
    resolver: zodResolver(wheelsetFormSchema),
    defaultValues: {
      nickname: '',
    },
  });

  useEffect(() => {
    async function loadData() {
        if (open) {
            setIsLoading(true);
            try {
                const components = await fetchAllMasterComponents();
                setMasterComponents(components);
            } catch (e: any) {
                toast({ variant: 'destructive', title: "Couldn't load parts", description: friendlyError(e, 'Please close this and try again.'), errorDetail: e });
            } finally {
                setIsLoading(false);
            }
        }
    }
    loadData();
  }, [open, toast]);

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      form.reset();
    }
  };
  
  const createComponentEntry = async (
      batch: ReturnType<IDatabase['batch']>,
      db: IDatabase,
      data: z.infer<typeof componentFieldSchema>,
      name: string,
      system: 'Drivetrain' | 'Wheelset',
      wheelsetId: string
  ) => {
      let masterId = data.masterComponentId;

      if (data.type === 'manual' && data.manualBrand && data.manualModel) {
          const componentToMatch = {
              name,
              brand: data.manualBrand,
              model: data.manualModel,
              size: data.manualModel,
              system,
          };
          const existingMaster = await findExistingMasterComponent(db, componentToMatch);
          if (existingMaster) {
              masterId = existingMaster.id;
          } else {
              masterId = db.generateId();
              const slug = createComponentSlug(componentToMatch as Partial<MasterComponent>);
              batch.set('masterComponents', masterId, {
                  name,
                  brand: data.manualBrand,
                  model: data.manualModel,
                  size: data.manualModel,
                  system,
                  slug: slug || undefined,
              }, { merge: true });
          }
      }

      if (!masterId) return; // Skip if no ID could be determined

      const newComponentId = db.generateId();
      batch.setInSubcollection(`app_users/${user!.uid}/equipment/${equipment.id}`, 'components', newComponentId, {
          masterComponentId: masterId,
          purchaseDate: new Date(),
          wearPercentage: 0,
          lastServiceDate: null,
          wheelsetId,
          userId: user!.uid,
      });
  }

  const onSubmit = async (data: WheelsetFormValues) => {
    if (!user) {
      showSignInToast();
      return;
    }
    setIsSaving(true);
    const database = await getDb();
    const batch = database.batch();
    const wheelsetId = `wheelset_${Date.now()}`;

    try {
      // Update equipment with the new wheelset's nickname
      batch.updateInSubcollection(`app_users/${user.uid}`, 'equipment', equipment.id, {
        [`wheelsets.${wheelsetId}`]: data.nickname,
      });

      // Create components
      await createComponentEntry(batch, database, data.frontHub, 'Front Hub', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.rearHub, 'Rear Hub', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.frontRim, 'Front Rim', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.rearRim, 'Rear Rim', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.frontTire, 'Front Tire', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.rearTire, 'Rear Tire', 'Wheelset', wheelsetId);
      await createComponentEntry(batch, database, data.cassette, 'Cassette', 'Drivetrain', wheelsetId);

      await batch.commit();

      toast({ title: 'Wheelset Added!', description: `${data.nickname} has been added to your ${equipment.name}.` });
      onSuccess();
      handleOpenChange(false);
    } catch (error: any) {
      toast({ variant: 'destructive', title: "Couldn't add the wheelset", description: friendlyError(error, 'Please try again.'), errorDetail: error });
    } finally {
      setIsSaving(false);
    }
  };
  
  const ComponentSelector = ({ name, label }: { name: keyof WheelsetFormValues, label: string }) => {
      const componentType = form.watch(name as any)?.type || 'db';
      const componentName = label.replace(/ Model/g, ''); // "Front Hub Model" -> "Front Hub"

      const filteredOptions = useMemo(() => masterComponents.filter(c => c.name === componentName), [masterComponents, componentName]);
      const brands = useMemo(() => [...new Set(filteredOptions.map(c => c.brand).filter(Boolean))].sort(), [filteredOptions]);
      
      return (
           <Accordion type="single" collapsible className="w-full" defaultValue="item-1">
                <AccordionItem value="item-1">
                    <AccordionTrigger>Select {label}</AccordionTrigger>
                    <AccordionContent className="space-y-4 pt-4">
                        <FormField control={form.control} name={`${name}.masterComponentId` as any} render={({ field }) => (
                            <FormItem>
                                <FormLabel>Brand</FormLabel>
                                 <Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select from database..." /></SelectTrigger></FormControl><SelectContent>{filteredOptions.map(o => <SelectItem key={o.id} value={o.id}>{componentLabel(o)}</SelectItem>)}</SelectContent></Select>
                                <FormMessage />
                            </FormItem>
                        )}/>
                    </AccordionContent>
                </AccordionItem>
                <AccordionItem value="item-2">
                    <AccordionTrigger>Or Add Manually</AccordionTrigger>
                     <AccordionContent className="space-y-4 pt-4">
                         <div className="grid grid-cols-2 gap-4">
                            <FormField control={form.control} name={`${name}.manualBrand` as any} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Zipp" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>)}/>
                            <FormField control={form.control} name={`${name}.manualModel` as any} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="e.g., 303 Firecrest" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>)}/>
                         </div>
                     </AccordionContent>
                </AccordionItem>
            </Accordion>
      )
  };


  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add New Wheelset</DialogTitle>
          <DialogDescription>
            Define the components for your new wheelset. This will create a new set of trackable parts.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto pr-2">
            
            <FormField
              control={form.control}
              name="nickname"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Wheelset Nickname</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., Race Day Wheels" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <Separator />
            <h4 className="font-semibold">Components</h4>
            {isLoading ? <Loader2 className="animate-spin" /> : (
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                    <ComponentSelector name="frontHub" label="Front Hub" />
                    <ComponentSelector name="rearHub" label="Rear Hub" />
                    <ComponentSelector name="frontRim" label="Front Rim" />
                    <ComponentSelector name="rearRim" label="Rear Rim" />
                    <ComponentSelector name="frontTire" label="Front Tire" />
                    <ComponentSelector name="rearTire" label="Rear Tire" />
                    <ComponentSelector name="cassette" label="Cassette" />
                </div>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving || isLoading}>
                {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Add Wheelset
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
