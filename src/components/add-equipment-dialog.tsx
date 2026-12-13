
'use client';

import { useState, useMemo, useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { fetchAllDocsPaginated } from '@/backend/dbPagination';
import { CalendarIcon, Loader2, Bike, FileInput, FilePlus } from 'lucide-react';
import Link from 'next/link';
import { format, subDays } from 'date-fns';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { getDb } from '@/backend';
import type { Equipment } from '@/lib/types';
import { Separator } from './ui/separator';
import { BIKE_TYPES } from '@/lib/constants';
import { frameSizeKey, sortFrameSizes } from '@/lib/frame-sizes';


const equipmentFormSchema = z.object({
  brand: z.string().optional(),
  name: z.string().min(2, { message: 'Nickname is required.' }),
  bikeIdentifier: z.string().min(1, { message: 'Please select a bike.' }),
  // Optional: many riders don't know it. The save uses today when it's blank.
  purchaseDate: z.date().optional(),
  purchasePrice: z.coerce.number().min(0, { message: 'Price cannot be negative.' }),
  serialNumber: z.string().optional(),
  frameSize: z.string().optional(),
  purchaseCondition: z.enum(['new', 'used']),
  estimatedMileage: z.coerce.number().min(0, { message: 'Mileage must be a positive number.' }).optional(),
  // Asked only when the catalog entry has no type (it drives terrain and e-bike wear).
  bikeType: z.string().optional(),
});


export type EquipmentFormValues = z.infer<typeof equipmentFormSchema>;

interface BikeModelOption {
  id: string;
  brand: string;
  model: string;
  modelYear: number;
  type: string | null;
}

interface AddEquipmentDialogProps {
  onAddEquipment: (equipment: EquipmentFormValues) => Promise<void>;
  /** Open straight away with this catalog bike picked (from "Add it to my garage"). */
  preselect?: { brand: string; bikeModelId: string } | null;
}

export function AddEquipmentDialog({ onAddEquipment, preselect }: AddEquipmentDialogProps) {
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const [bikeBrands, setBikeBrands] = useState<string[]>([]);
  const [modelOptions, setModelOptions] = useState<BikeModelOption[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(true);
  
  const form = useForm<EquipmentFormValues>({
    resolver: zodResolver(equipmentFormSchema),
    defaultValues: {
        brand: '',
      purchasePrice: 0,
      serialNumber: '',
      frameSize: '',
      purchaseCondition: 'new',
    },
  });

  const selectedBrand = useWatch({
      control: form.control,
      name: 'brand'
  }) as string | undefined;
  
  const purchaseCondition = useWatch({ control: form.control, name: 'purchaseCondition' });
  const purchaseDate = useWatch({ control: form.control, name: 'purchaseDate' });

  const showEstimatedMileage = useMemo(() => {
    if (purchaseCondition === 'used') return true;
    if (purchaseDate && purchaseDate < subDays(new Date(), 7)) return true;
    return false;
  }, [purchaseCondition, purchaseDate]);

  useEffect(() => {
    async function fetchBikeBrands() {
      if (!open) return;
      setIsLoadingModels(true);
      try {
        const database = await getDb();
        const docs = await fetchAllDocsPaginated<{ brand: string; model: string; modelYear: number }>(
          database,
          'bikeModels',
          500,
          'brand'
        );

        const brands = [...new Set(docs.map((doc) => doc.data?.brand).filter((brand): brand is string => Boolean(brand)))].sort();
        setBikeBrands(brands);
      } catch (error) {
        console.error('Error fetching bike models:', error);
        toast({ variant: 'destructive', title: "Couldn't load bike models", description: 'Please close this and try again.' });
      } finally {
        setIsLoadingModels(false);
      }
    }
    fetchBikeBrands();
  }, [open, toast]);

  useEffect(() => {
    async function fetchModelsForBrand() {
      if (!selectedBrand) {
        setModelOptions([]);
        return;
      }
      setIsLoadingModels(true);
      try {
        const database = await getDb();
        const querySnapshot = await database.getDocs<BikeModelOption>(
          'bikeModels',
          { type: 'where', field: 'brand', op: '==', value: selectedBrand },
          { type: 'orderBy', field: 'model', direction: 'asc' },
          { type: 'limit', value: 500 }
        );

        setModelOptions(querySnapshot.docs.map((doc) => ({
          id: doc.id,
          brand: doc.data?.brand || '',
          model: doc.data?.model || '',
          modelYear: doc.data?.modelYear || 0,
          type: (doc.data as any)?.type || null,
        })));
      } catch (error) {
        console.error('Error fetching bike models for brand:', error);
        toast({ variant: 'destructive', title: "Couldn't load bike models", description: 'Please pick the brand again.' });
      } finally {
        setIsLoadingModels(false);
      }
    }
    fetchModelsForBrand();
  }, [selectedBrand, open, toast]);

  const availableModels = useMemo(() => {
    if (!selectedBrand) return [];
    return modelOptions;
  }, [selectedBrand, modelOptions]);

  const selectedModelId = useWatch({ control: form.control, name: 'bikeIdentifier' });
  const selectedModel = availableModels.find((m) => m.id === selectedModelId);
  const needsBikeType = !!selectedModel && !selectedModel.type;

  // Frame sizes this catalog bike lists for parts that change with size (crank,
  // bar, stem, seatpost). When it has some, the rider picks from them, so their
  // parts get the right size.
  const [frameSizeOptions, setFrameSizeOptions] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    setFrameSizeOptions([]);
    if (!selectedModelId) return;
    (async () => {
      try {
        const database = await getDb();
        const snap = await database.getDocs<{ sizeVariants?: Record<string, string> | null }>(
          'bikeModelComponents',
          { type: 'where', field: 'bikeModelId', op: '==', value: selectedModelId },
        );
        const keys = snap.docs.flatMap((d) => Object.keys(d.data?.sizeVariants ?? {})).map((k) => frameSizeKey(k)).filter((k): k is string => !!k);
        if (!cancelled) setFrameSizeOptions(sortFrameSizes(keys));
      } catch (error) {
        console.error('Could not load frame sizes for the selected bike:', error);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedModelId]);
  

  useEffect(() => {
    if (!preselect) return;
    setOpen(true);
    form.setValue('brand', preselect.brand);
    form.setValue('bikeIdentifier', preselect.bikeModelId);
  }, [preselect, form]);

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      form.reset();
    }
  };

  async function onSubmit(data: EquipmentFormValues) {
    if (needsBikeType && !data.bikeType) {
      form.setError('bikeType', { message: 'Pick the type of bike, so wear is estimated for the right terrain.' });
      return;
    }
    setIsSubmitting(true);
    try {
        await onAddEquipment(data);
        toast({
            title: 'Bike Added!',
            description: `${data.name} has been added to your inventory.`,
        });
        handleOpenChange(false);
    } catch (error) {
        // The error toast is handled in the onAddEquipment function itself
    } finally {
        setIsSubmitting(false);
    }
  }

  const CalendarControl = ({field}: {field: any}) => {
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);
    
    const CalendarButton = (
      <Button
        variant={"outline"}
        className={cn(
          "w-full pl-3 text-left font-normal",
          !field.value && "text-muted-foreground"
        )}
      >
        {field.value ? (
          format(field.value, "PPP")
        ) : (
          <span>Pick a date</span>
        )}
        <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
      </Button>
    )

    const CalendarComponent = (
       <Calendar
        mode="single"
        captionLayout="dropdown-buttons"
        fromYear={1980}
        toYear={new Date().getFullYear()}
        fixedWeeks
        selected={field.value}
        onSelect={(date) => {
          if(date) field.onChange(date);
          setIsCalendarOpen(false);
        }}
        disabled={(date) =>
          date > new Date() || date < new Date("1900-01-01")
        }
        initialFocus
      />
    );
    
    if (isMobile) {
      return (
        <Dialog open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
          <DialogTrigger asChild>
            <FormControl>{CalendarButton}</FormControl>
          </DialogTrigger>
          <DialogContent className="w-auto p-0">
            <DialogTitle className="sr-only">Select date</DialogTitle>
            {CalendarComponent}
          </DialogContent>
        </Dialog>
      );
    }
    
    return (
       <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
          <PopoverTrigger asChild>
            <FormControl>{CalendarButton}</FormControl>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            {CalendarComponent}
          </PopoverContent>
        </Popover>
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Bike className="mr-2 h-4 w-4" />
          Add Bike
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add New Bike</DialogTitle>
          <DialogDescription>
            Select a bike from our database and give it a nickname.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto pr-6">
            <div className="grid grid-cols-2 gap-4">
                 <FormField
                  control={form.control}
                  name="brand"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Brand</FormLabel>
                       <Select 
                        onValueChange={(brand) => {
                           field.onChange(brand);
                           form.setValue('bikeIdentifier', '');
                        }}
                        value={field.value}
                        disabled={isLoadingModels}
                       >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={isLoadingModels ? "Loading..." : "Select a brand"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {bikeBrands.map(brand => (
                              <SelectItem key={brand} value={brand}>{brand}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="bikeIdentifier"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Model</FormLabel>
                      <Select 
                        onValueChange={field.onChange} 
                        value={field.value}
                        disabled={!selectedBrand || isLoadingModels}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={isLoadingModels ? "Loading..." : "Select a model"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {availableModels.map(bike => (
                            <SelectItem key={bike.id} value={bike.id}>
                                {bike.model} ({bike.modelYear})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
            </div>
            {needsBikeType && (
              <FormField
                control={form.control}
                name="bikeType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Type of bike</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select the type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {BIKE_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            
            <div className="pt-4 space-y-2">
                <Separator />
                <p className="text-sm text-center font-medium">Can&apos;t find your bike?</p>
                <p className="text-sm text-center text-muted-foreground">Copy the spec list from the maker&apos;s website and paste it in. We&apos;ll fill in the parts for you.</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <Button type="button" className="w-full" asChild>
                        <Link href="/import-text"><FileInput className="mr-2 h-4 w-4" /> Paste the spec list</Link>
                    </Button>
                     <Button type="button" variant="outline" className="w-full" asChild>
                        <Link href="/add-bike-model"><FilePlus className="mr-2 h-4 w-4" /> Type it in myself</Link>
                    </Button>
                </div>
                <p className="text-sm text-center text-muted-foreground">
                    Bought it from another EQPMGR rider? <Link href="/transfer" className="underline">Enter their transfer code</Link> to get the bike with its full record.
                </p>
                <Separator />
            </div>


            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nickname</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., My trusty steed" value={field.value ?? ''} onChange={field.onChange} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <FormField
              control={form.control}
              name="purchaseCondition"
              render={({ field }) => (
                <FormItem className="space-y-3">
                  <FormLabel>Condition</FormLabel>
                  <FormControl>
                    <RadioGroup
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                      className="flex space-x-4"
                    >
                      <FormItem className="flex items-center space-x-2 space-y-0">
                        <FormControl>
                          <RadioGroupItem value="new" />
                        </FormControl>
                        <FormLabel className="font-normal">New</FormLabel>
                      </FormItem>
                      <FormItem className="flex items-center space-x-2 space-y-0">
                        <FormControl>
                          <RadioGroupItem value="used" />
                        </FormControl>
                        <FormLabel className="font-normal">Used</FormLabel>
                      </FormItem>
                    </RadioGroup>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="purchaseDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Purchase Date (optional)</FormLabel>
                    <CalendarControl field={field} />
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="purchasePrice"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Purchase Price ($)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        placeholder="e.g., 5000"
                        value={field.value ?? ''}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {showEstimatedMileage && (
              <FormField
                control={form.control}
                name="estimatedMileage"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Estimated Current Mileage (km)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        placeholder="e.g., 1500"
                        value={field.value ?? ''}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                  control={form.control}
                  name="frameSize"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Frame Size</FormLabel>
                      {frameSizeOptions.length > 0 ? (
                        <Select onValueChange={field.onChange} value={field.value || undefined}>
                          <FormControl>
                            <SelectTrigger><SelectValue placeholder="Pick your size" /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {frameSizeOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (
                        <FormControl>
                          <Input placeholder="e.g., 56cm or Large" {...field} value={field.value ?? ''} />
                        </FormControl>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              <FormField
                  control={form.control}
                  name="serialNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Serial Number</FormLabel>
                      <FormControl>
                        <Input placeholder="Optional" {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
            </div>
             <DialogFooter className="sticky bottom-0 bg-background pt-4 -mx-6 px-6 -mb-6 pb-6">
              <Button type="submit" disabled={isSubmitting || form.getValues('bikeIdentifier') === ''}>
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Equipment
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
